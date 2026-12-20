// A machine for each order (owner's pick 18, 2026-12-16): the swap pours (swapTank/), a limit
// floats, DCA drips, VWAP turns a wheel and Buy all fills its glasses. Pure: the form's own
// figures in, a drawing's plan out. Nothing here reads, and nothing is drawn that the form did
// not already have: a figure not read is planned as not read, never as zero.

/* ── A limit floats ───────────────────────────────────────────────────────────────────────── */

/**
 * A limit order against the market, as a float over water. `market` and `limit` are the same
 * rate, coin bought per coin sold. Heights run 0 (floor) to 1 (top), on a log scale with the
 * market at the middle, so 10% above reads the same at any price.
 */
/** A rate in a few figures: "0.2314", "1,284", "0.00001234". */
export function rateText(n: number): string {
  if (!Number.isFinite(n)) return '–';
  return n >= 1000 ? Math.round(n).toLocaleString('en-US') : n.toLocaleString('en-US', { maximumSignificantDigits: 4 });
}

export type FloatPlan =
  | { kind: 'none' }
  | { kind: 'unread'; limit: number }
  | { kind: 'read'; water: number; float: number; side: 'above' | 'at' | 'below'; gapPct: number };

/** Within this much of the market, the float sits on the water. */
const AT_PCT = 0.1;
/** The least the drawing spans either side of the market: ±25%. */
const MIN_SPAN = Math.log(1.25);

const finitePos = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

/** Where on the drawing a rate stands, given the market and the span either side of it. */
const heightOf = (rate: number, market: number, span: number) => Math.min(0.94, Math.max(0.06, 0.5 + Math.log(rate / market) / (2 * span)));

/** The span that keeps every rate on the drawing with room to spare. */
function spanFor(market: number, rates: readonly number[]): number {
  let far = 0;
  for (const r of rates) far = Math.max(far, Math.abs(Math.log(r / market)));
  return Math.max(MIN_SPAN, far * 1.25);
}

export function floatPlan(market: number | null, limit: number | null, others: readonly number[] = []): FloatPlan {
  if (!finitePos(limit)) return { kind: 'none' };
  if (!finitePos(market)) return { kind: 'unread', limit };
  const span = spanFor(market, [limit, ...others.filter(finitePos)]);
  const gapPct = (limit / market - 1) * 100;
  return {
    kind: 'read',
    water: 0.5,
    float: heightOf(limit, market, span),
    side: Math.abs(gapPct) < AT_PCT ? 'at' : gapPct > 0 ? 'above' : 'below',
    gapPct,
  };
}

/** Open orders' floats on the same drawing: each one's height, by the same span as the form's float. */
export function otherFloats(market: number | null, limit: number | null, others: readonly number[]): number[] {
  if (!finitePos(market)) return [];
  const span = spanFor(market, [...(finitePos(limit) ? [limit] : []), ...others.filter(finitePos)]);
  return others.filter(finitePos).map((r) => heightOf(r, market, span));
}

/** A rate from an order's two amounts and their decimals: what it takes per coin it gives. Null when it cannot be told. */
export function orderRate(making: string | undefined, taking: string | undefined, makingDecimals: number | null, takingDecimals: number | null): number | null {
  if (makingDecimals === null || takingDecimals === null || !making || !taking) return null;
  const m = Number(making) / 10 ** makingDecimals;
  const t = Number(taking) / 10 ** takingDecimals;
  return finitePos(m) && finitePos(t) ? t / m : null;
}

/* ── DCA drips ────────────────────────────────────────────────────────────────────────────── */

/** The buys as drops: how many in all, how many have fallen, how many are left. */
export interface DripPlan {
  drops: number;
  fallen: number;
  left: number;
}

/** The form's plan: every drop still in the tap. */
export const formDrip = (numBuys: number): DripPlan => ({ drops: numBuys, fallen: 0, left: numBuys });

const big = (s: unknown): bigint | null => {
  if (typeof s !== 'string' && typeof s !== 'number') return null;
  try {
    const b = BigInt(s);
    return b >= 0n ? b : null;
  } catch {
    return null;
  }
};

/**
 * A running DCA, from Jupiter's own figures: what was put in, spent and taken back, and the size
 * of each buy. Null when any of them was not read: drawn as not read, never as empty.
 */
export function orderDrip(o: { inDeposited?: unknown; inUsed?: unknown; inWithdrawn?: unknown; inAmountPerCycle?: unknown }): DripPlan | null {
  const dep = big(o.inDeposited);
  const used = big(o.inUsed);
  const out = big(o.inWithdrawn) ?? 0n;
  const per = big(o.inAmountPerCycle);
  if (dep === null || used === null || per === null || per === 0n || used > dep) return null;
  // A buy can spend a little less than its share (rounding), so the fallen are counted to the nearest.
  const fallen = Number((used + per / 2n) / per);
  // Left: the buys the order still has, but no more than what is still in it can pay for.
  const planned = Number((dep + per / 2n) / per);
  const leftIn = dep - used - out;
  const left = Math.max(0, Math.min(planned - fallen, leftIn > 0n ? Number((leftIn + per - 1n) / per) : 0));
  return { drops: fallen + left, fallen, left };
}

/* ── VWAP turns a wheel ───────────────────────────────────────────────────────────────────── */

export type PaddleState = 'waiting' | 'sending' | 'unconfirmed' | 'filled' | 'missed';

/** One paddle a slice. `turn`: how far round the wheel has gone, a whole turn for the whole order. */
export interface WheelPlan {
  paddles: PaddleState[];
  turn: number;
}

export function wheelOf(slices: readonly { state: PaddleState }[]): WheelPlan {
  const paddles = slices.map((s) => s.state);
  const done = paddles.filter((s) => s === 'filled').length;
  return { paddles, turn: paddles.length ? done / paddles.length : 0 };
}

/** The form's wheel, before anything is sent: every paddle waiting. */
export const formWheel = (slices: number): WheelPlan => ({ paddles: Array.from({ length: Math.max(0, slices) }, () => 'waiting' as const), turn: 0 });

/* ── Buy all fills its glasses ────────────────────────────────────────────────────────────── */

export type GlassState = 'planned' | 'pouring' | 'bought' | 'unconfirmed' | 'failed' | 'out';

export interface GlassPlan {
  key: string;
  symbol: string;
  /** Its line on the glass, 0 to 1: its share of the order against the largest share. */
  level: number;
  state: GlassState;
}

type Tone = 'ok' | 'warn' | 'err' | 'busy' | 'muted';
const BY_TONE: Record<Exclude<Tone, 'busy'>, GlassState> = { ok: 'bought', warn: 'unconfirmed', err: 'failed', muted: 'planned' };

/**
 * One glass a coin, from the order's own rows. A coin the split gives nothing is an empty glass
 * set aside; the largest share fills its glass to the line, and the others stand in proportion.
 * `running`: the order is being bought. A row is also busy before that ("Comparing our pool…"),
 * and a glass pours only while its coin is really being bought.
 */
export function glassesOf(rows: readonly { key: string; symbol: string; status?: { tone: Tone } }[], pcts: readonly number[] | null, running: boolean): GlassPlan[] {
  const shares = rows.map((_, i) => (pcts ? Math.max(0, pcts[i] ?? 0) : 1));
  const most = Math.max(0, ...shares);
  return rows.map((r, i) => {
    const level = most > 0 ? shares[i]! / most : 0;
    const tone = r.status?.tone;
    const state: GlassState = level === 0 ? 'out' : !tone ? 'planned' : tone === 'busy' ? (running ? 'pouring' : 'planned') : BY_TONE[tone];
    return { key: r.key, symbol: r.symbol, level, state };
  });
}
