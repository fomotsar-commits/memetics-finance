// Compact price-history feed for the /solana swap page's buy token, from
// GeckoTerminal's keyless API — read through OUR OWN ORIGIN, never the
// third-party host directly, and never any other host. See
// src/lib/geckoTerminal/edge.ts.
//
// CHANGED 2026-09-10. The paragraph here used to say "this module fetches
// client-direct" and treat that as the safe default. It was not. GT keyless is
// ~30 req/min PER IP and every surface in the tab shares it (useToweliPrice /
// usePriceHistory / the bungalow strip / the chart / the tape), so a visitor
// spent their own budget on themselves and got a 429 whose missing CORS header
// made the browser report a policy block. 46 of 64 prod routes logged it.
//
// The module-scope TTL caches below still matter — they stop THIS tab asking
// twice — but they could never help the tab next door. The `s-maxage` on
// api/_lib/gecko-read.js does: the CDN answers, so upstream sees ~1 request per
// distinct URL per 45s across every visitor at once.
//
// HARD RULE — no market cap / FDV. GeckoTerminal payloads carry fdv_usd /
// market_cap_usd on both the pools and ohlcv envelopes. This module must NEVER
// expose them: the Solana surfaces deliberately render no market-cap/FDV
// numbers (house "no-FDV" rule). Only price/close data leaves this module.

import { geckoEdgeUrl } from './geckoTerminal/edge';

export type ChartTimeframe = '1H' | '1D' | '1W';

export interface OhlcvPoint {
  /** Unix seconds. */
  ts: number;
  /** Close price in USD. */
  close: number;
  /** The candle's own high and low in USD, when GeckoTerminal sent them; never past the close. */
  high?: number;
  low?: number;
}

// GT's versioned Accept header — pins the response shape we parse.
const GT_ACCEPT = 'application/json;version=20230302';

// Per-timeframe OHLCV query: endpoint path segment + aggregate + candle count.
// '1H' = 60×1m, '1D' = 96×15m, '1W' = 42×4h.
const TF_QUERY: Record<ChartTimeframe, { path: 'minute' | 'hour'; aggregate: number; limit: number }> = {
  '1H': { path: 'minute', aggregate: 1, limit: 60 },
  '1D': { path: 'minute', aggregate: 15, limit: 96 },
  '1W': { path: 'hour', aggregate: 4, limit: 42 },
};

// ─── caches (module scope; session-lived) ────────────────────────────────────
// OHLCV per `${mint}|${tf}`, 60s TTL. Pool lookup per mint, 10min TTL — the
// top pool for a token changes far more slowly than its price.
const OHLCV_TTL_MS = 60_000;
const POOL_TTL_MS = 10 * 60_000;
const ohlcvCache = new Map<string, { at: number; points: OhlcvPoint[] }>();
const poolCache = new Map<string, { at: number; pool: string }>();

// ─── pure helpers (unit-tested; no fetch) ────────────────────────────────────

/**
 * Extract the top pool's address from a GT `/tokens/{mint}/pools` payload.
 * GT's default sort puts the best/top pool first; its `id` is
 * `solana_<poolAddress>` — the prefix is stripped. Null when the token has no
 * indexed pool (or the payload is malformed) — the caller throws and the
 * component renders its honest empty state.
 */
export function topPoolAddress(raw: unknown, mint?: string): string | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const data = (raw as { data?: unknown }).data;
  if (!Array.isArray(data) || data.length === 0) return null;
  // A pool's candles are its BASE coin's price. With the mint named, the top pool where it is the
  // base coin: the top pool overall can be one where it is the quote coin, and its chart is then
  // another coin's price under this coin's name. A payload that names no base coins keeps the old rule.
  const baseOf = (pool: unknown): string | null => {
    const id = (pool as { relationships?: { base_token?: { data?: { id?: unknown } } } } | null)?.relationships?.base_token?.data?.id;
    return typeof id === 'string' ? id : null;
  };
  const named = mint !== undefined && data.some((d) => baseOf(d) !== null);
  const first: unknown = named ? data.find((d) => baseOf(d) === `solana_${mint}`) : data[0];
  if (first === undefined) return null;
  if (typeof first !== 'object' || first === null) return null;
  const id = (first as { id?: unknown }).id;
  if (typeof id !== 'string') return null;
  const addr = id.startsWith('solana_') ? id.slice('solana_'.length) : id;
  return addr === '' ? null : addr;
}

/**
 * Parse a GT `ohlcv_list` value — rows of [ts, open, high, low, close, volume]
 * — into close-price points. Defensive by design: rows that aren't arrays or
 * carry a non-finite ts/close are DROPPED (never zero-filled), and the result
 * is sorted ASCENDING by ts because GT returns newest-first.
 */
export function parseOhlcvList(raw: unknown): OhlcvPoint[] {
  if (!Array.isArray(raw)) return [];
  const out: OhlcvPoint[] = [];
  for (const row of raw) {
    if (!Array.isArray(row)) continue;
    const ts: unknown = row[0];
    const close: unknown = row[4];
    if (typeof ts !== 'number' || !Number.isFinite(ts)) continue;
    if (typeof close !== 'number' || !Number.isFinite(close)) continue;
    const high: unknown = row[2];
    const low: unknown = row[3];
    const p: OhlcvPoint = { ts, close };
    if (typeof high === 'number' && Number.isFinite(high)) p.high = Math.max(high, close);
    if (typeof low === 'number' && Number.isFinite(low)) p.low = Math.min(low, close);
    out.push(p);
  }
  out.sort((a, b) => a.ts - b.ts);
  return out;
}

// Inner padding so the stroke never clips at the viewBox edge.
const PAD = 4;

const fmt = (v: number): string => String(Math.round(v * 100) / 100);

/**
 * SVG path ("M x y L x y …") through the close prices, x spread across
 * [PAD, width−PAD], y inverted (higher price = smaller y) into
 * [PAD, height−PAD]. A flat series draws a centered horizontal line; a single
 * point draws a full-width flat line; no points → ''.
 */
export function linePath(points: OhlcvPoint[], width: number, height: number): string {
  if (points.length === 0 || width <= PAD * 2 || height <= PAD * 2) return '';
  const closes = points.map((p) => p.close);
  const min = Math.min(...closes);
  const span = Math.max(...closes) - min;
  const innerW = width - PAD * 2;
  const innerH = height - PAD * 2;
  const yOf = (close: number): number => {
    const norm = span === 0 ? 0.5 : (close - min) / span;
    return PAD + (1 - norm) * innerH;
  };
  if (points.length === 1) {
    const y = fmt(yOf(closes[0] ?? 0));
    return `M ${fmt(PAD)} ${y} L ${fmt(width - PAD)} ${y}`;
  }
  const n = points.length;
  return points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${fmt(PAD + (i / (n - 1)) * innerW)} ${fmt(yOf(p.close))}`)
    .join(' ');
}

/**
 * The line path closed down to the bottom edge — the subtle area fill under
 * the line. '' when there is nothing to draw.
 */
export function areaPath(points: OhlcvPoint[], width: number, height: number): string {
  const line = linePath(points, width, height);
  if (line === '') return '';
  return `${line} L ${fmt(width - PAD)} ${fmt(height)} L ${fmt(PAD)} ${fmt(height)} Z`;
}

/**
 * Percent change over the range (last close vs first close). Null when there
 * are fewer than 2 points or the first close is 0/non-finite (no honest
 * denominator).
 */
export function rangeChangePct(points: OhlcvPoint[]): number | null {
  if (points.length < 2) return null;
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return null;
  if (!Number.isFinite(first.close) || !Number.isFinite(last.close) || first.close === 0) return null;
  return ((last.close - first.close) / first.close) * 100;
}

/**
 * USD price for display. Sub-$1 prices keep 4 significant digits so a real
 * sub-cent price never renders as "$0.00"; $1+ renders as a plain 2-decimal
 * figure.
 */
export function formatChartPrice(n: number): string {
  if (!Number.isFinite(n)) return '—';
  if (n !== 0 && Math.abs(n) < 1) {
    return `$${n.toLocaleString('en-US', { maximumSignificantDigits: 4 })}`;
  }
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// ─── fetch path ──────────────────────────────────────────────────────────────

async function gtJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const res = await fetch(url, { headers: { Accept: GT_ACCEPT }, signal });
  if (!res.ok) throw new Error(`GeckoTerminal request failed (${res.status})`);
  return res.json() as Promise<unknown>;
}

/** The pool the chart is drawn from (cached with it), for what is drawn over the chart. */
export async function chartPoolFor(mint: string, signal?: AbortSignal): Promise<string> {
  return resolveTopPool(mint, signal);
}

async function resolveTopPool(mint: string, signal?: AbortSignal): Promise<string> {
  const cached = poolCache.get(mint);
  if (cached && Date.now() - cached.at < POOL_TTL_MS) return cached.pool;
  const body = await gtJson(geckoEdgeUrl(`/networks/solana/tokens/${mint}/pools`, { page: 1 }), signal);
  const pool = topPoolAddress(body, mint);
  if (pool === null) throw new Error('No indexed pool for this token');
  poolCache.set(mint, { at: Date.now(), pool });
  return pool;
}

/**
 * Close-price series for a token's top Solana pool. Throws when the token has
 * no indexed pool or GT is unreachable — the component turns that into its
 * single honest "Chart unavailable" line. Results are TTL-cached (see above).
 */
export async function fetchTokenOhlcv(mint: string, tf: ChartTimeframe, signal?: AbortSignal): Promise<OhlcvPoint[]> {
  const key = `${mint}|${tf}`;
  const cached = ohlcvCache.get(key);
  if (cached && Date.now() - cached.at < OHLCV_TTL_MS) return cached.points;

  const pool = await resolveTopPool(mint, signal);
  const q = TF_QUERY[tf];
  const body = await gtJson(
    geckoEdgeUrl(`/networks/solana/pools/${pool}/ohlcv/${q.path}`, {
      aggregate: q.aggregate,
      limit: q.limit,
      currency: 'usd',
    }),
    signal,
  );
  // Only the ohlcv_list leaves this envelope — never fdv/mcap (see HARD RULE).
  const list = (body as { data?: { attributes?: { ohlcv_list?: unknown } } } | null)?.data?.attributes?.ohlcv_list;
  const points = parseOhlcvList(list);
  // Cache empties too: a pool with no candles yet shouldn't be re-hit per render.
  ohlcvCache.set(key, { at: Date.now(), points });
  return points;
}

// ─── the chart as a shoreline (owner's pick 31, 2026-12-16) ──────────────────
// The price is water. The highest and lowest the window reached are tide marks on the wall, and
// the wallet's own trades in this pool stand in the water as posts, each as tall as the price it
// got. Only what was read is drawn: a trade whose price cannot be told is a dashed post.

/** The fields of a pool trade this needs (geckoTerminal/poolTrades.ts). */
export interface ShoreTrade {
  at: string;
  wallet: string | null;
  usd: number | null;
  fromTokenAddress: string | null;
  toTokenAddress: string | null;
  fromTokenAmount: string | null;
  toTokenAmount: string | null;
}

/** One of the wallet's trades of the coin: when, which way, how much and at what price (USD). */
export interface ShorePost {
  ts: number;
  side: 'buy' | 'sell';
  amount: number | null;
  price: number | null;
}

const pos = (v: number | null): v is number => v !== null && Number.isFinite(v) && v > 0;

/**
 * The wallet's own trades of `mint` between two times (unix seconds), oldest first. By address
 * only: the wallet the trade was sent from, and the coin by its mint. A trade with neither leg
 * the coin is not this coin's.
 */
export function yourTrades(trades: readonly ShoreTrade[], wallet: string, mint: string, fromTs: number, toTs: number): ShorePost[] {
  const out: ShorePost[] = [];
  for (const t of trades) {
    if (!wallet || t.wallet !== wallet) continue;
    const ts = Date.parse(t.at) / 1000;
    if (!Number.isFinite(ts) || ts < fromTs || ts > toTs) continue;
    const side = t.toTokenAddress === mint ? 'buy' : t.fromTokenAddress === mint ? 'sell' : null;
    if (!side) continue;
    const raw = Number(side === 'buy' ? t.toTokenAmount : t.fromTokenAmount);
    const amount = Number.isFinite(raw) && raw > 0 ? raw : null;
    out.push({ ts, side, amount, price: pos(amount) && pos(t.usd) ? t.usd / amount : null });
  }
  return out.sort((a, b) => a.ts - b.ts);
}

export interface Shore {
  /** The water: the price closed down to the floor. */
  water: string;
  /** Its surface: the price line. */
  surface: string;
  /** The tide marks: the highest and lowest price of the window, and where they stand (0 top, 1 floor). */
  high: { value: number; at: number };
  low: { value: number; at: number };
  /** The posts, across (0 to 1) and how high they stand (0 top, 1 floor). `read`: its price was told. */
  posts: (ShorePost & { x: number; top: number; read: boolean })[];
}

/** The chart drawn as water in a `width` by `height` box, or null with nothing to draw. */
export function shoreline(points: readonly OhlcvPoint[], allPosts: readonly ShorePost[], width: number, height: number): Shore | null {
  if (points.length === 0 || width <= PAD * 2 || height <= PAD * 2) return null;
  const first = points[0]!;
  const last = points[points.length - 1]!;
  // A trade from before the window is not drawn, so it does not stretch the scale either.
  const posts = allPosts.filter((p) => p.ts >= first.ts);
  const highOf = (p: OhlcvPoint) => p.high ?? p.close;
  const lowOf = (p: OhlcvPoint) => p.low ?? p.close;
  let hi = highOf(first);
  let lo = lowOf(first);
  for (const p of points) {
    hi = Math.max(hi, highOf(p));
    lo = Math.min(lo, lowOf(p));
  }
  const high = hi;
  const low = lo;
  for (const p of posts) if (pos(p.price)) [hi, lo] = [Math.max(hi, p.price), Math.min(lo, p.price)];
  // Room above the high mark and a floor below the low one, so the water never fills the box. The
  // marks' words stand in that room (PairChart), outside the band the price and the posts move in.
  const span = hi - lo || Math.abs(hi) || 1;
  const top = hi + span * 0.2;
  const floor = Math.max(0, lo - span * 0.35);
  const innerW = width - PAD * 2;
  const yOf = (v: number) => PAD + ((top - v) / (top - floor)) * (height - PAD * 2);
  const t0 = first.ts;
  const t1 = last.ts;
  const xOf = (ts: number) => PAD + (t1 === t0 ? 1 : Math.min(1, Math.max(0, (ts - t0) / (t1 - t0)))) * innerW;
  const line = points.length === 1
    ? `M ${fmt(PAD)} ${fmt(yOf(first.close))} L ${fmt(width - PAD)} ${fmt(yOf(first.close))}`
    : points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${fmt(xOf(p.ts))} ${fmt(yOf(p.close))}`).join(' ');
  /** The price at a time, from the two candles either side of it. */
  const closeAt = (ts: number): number => {
    const k = points.findIndex((p) => p.ts >= ts);
    if (k === -1) return last.close;
    if (k === 0) return first.close;
    const a = points[k - 1]!;
    const b = points[k]!;
    return a.close + ((b.close - a.close) * (ts - a.ts)) / (b.ts - a.ts || 1);
  };
  return {
    surface: line,
    water: `${line} L ${fmt(width - PAD)} ${fmt(height)} L ${fmt(PAD)} ${fmt(height)} Z`,
    high: { value: high, at: yOf(high) / height },
    low: { value: low, at: yOf(low) / height },
    posts: posts.map((p) => ({ ...p, x: xOf(p.ts) / width, top: yOf(pos(p.price) ? p.price : closeAt(p.ts)) / height, read: pos(p.price) })),
  };
}
