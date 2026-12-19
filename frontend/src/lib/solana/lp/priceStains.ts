// Where a pool's price has been, and for how long (owner's pick 21, 2026-12-16: "a mark on the
// wall, darker where it stayed longer"). Read from the pool's own price record, which every pool
// read already carries (poolFinder.ts `history`): no call of its own. A range pool's: clmm/rangeStays.ts.
//
// A RECORD, NOT A CHART. cp-swap adds `price before the swap x seconds since the last one` to a
// running sum per side at every swap, and opens a slot at most every 15 seconds (ownPrice.ts). So
// between two slots the sum grew by price x time on one side and by time / price on the other: the
// square root of their ratio is the price, whatever the 15 seconds do to the clock.
import type { PoolView } from './poolFinder';
import { tokenDecimalsOf } from './poolList';

/** A price (the pairing coin per whole token) and how many seconds it stood. */
export interface Stay { price: number; secs: number }

export interface PriceStays {
  stays: readonly Stay[];
  /** The oldest moment the record still holds, in the chain's seconds. */
  since: number;
}

const Q32 = 2 ** 32;
const U128 = 1n << 128n;
/** A side's sum is read only where it grew by this much a second: under it, Q32.32 rounds the price away. */
const FINE = 1_000;

const usable = (x: number): boolean => Number.isFinite(x) && x > 0;

/** A pool's price record as stays, the last one reaching to the chain's clock at the price now. Null: not read, or nothing traded yet. */
export function poolStays(view: PoolView, chainNow: bigint | null): PriceStays | null {
  if (view.history.kind !== 'ok' || !view.history.obs.initialized) return null;
  const { obs } = view.history;
  const n = obs.observations.length;
  const latest = obs.observations[obs.index];
  if (!latest || latest.blockTimestamp <= 0n) return null;
  const lastUpdate = obs.lastUpdate > 0n ? obs.lastUpdate : latest.blockTimestamp;
  // Base units per base unit to whole coins per whole token.
  const scale = 10 ** (tokenDecimalsOf(view) - view.quote.decimals);
  // The ring from its oldest slot to its newest.
  const ring = Array.from({ length: n }, (_, k) => obs.observations[(obs.index + 1 + k) % n]!).filter((o) => o.blockTimestamp > 0n && o.blockTimestamp <= lastUpdate);
  const stays: Stay[] = [];
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1]!;
    const b = ring[i]!;
    const secs = Number((i === ring.length - 1 ? lastUpdate : b.blockTimestamp) - a.blockTimestamp);
    if (secs <= 0) continue;
    const d0 = Number((b.cumulative0 - a.cumulative0 + U128) % U128);
    const d1 = Number((b.cumulative1 - a.cumulative1 + U128) % U128);
    // `own`: the coin per token. `other`: tokens per coin.
    const [own, other] = view.quoteIsToken0 ? [d1, d0] : [d0, d1];
    const raw = own / secs >= FINE && other / secs >= FINE ? Math.sqrt(own / other) : own >= other ? own / secs / Q32 : (Q32 * secs) / other;
    if (usable(raw * scale)) stays.push({ price: raw * scale, secs });
  }
  const now = view.tokenReserve > 0n ? (Number(view.quoteReserve) / Number(view.tokenReserve)) * scale : NaN;
  const since = chainNow === null ? 0 : Number(chainNow - lastUpdate);
  if (usable(now) && since > 0) stays.push({ price: now, secs: since });
  return stays.length ? { stays, since: Number(ring[0]!.blockTimestamp) } : null;
}

/** The lowest and highest price it stood at. */
export function staysEnds(s: PriceStays): { lo: number; hi: number } {
  const all = s.stays.map((x) => x.price);
  return { lo: Math.min(...all), hi: Math.max(...all) };
}

/**
 * The stains on a wall `bins` marks wide whose edges are the prices `from` and `to`, on a log
 * scale: 0 is bare, 1 is where it stood longest. A stay off the wall leaves nothing on it, and the
 * longest stay still sets the scale, so a faint wall says the price was mostly elsewhere.
 */
export function stains(s: PriceStays, from: number, to: number, bins: number): number[] {
  const out = new Array<number>(bins).fill(0);
  if (!(from > 0) || !(to > from) || bins < 1) return out;
  const span = Math.log(to / from);
  let off = 0;
  for (const { price, secs } of s.stays) {
    const k = Math.floor((Math.log(price / from) / span) * bins);
    if (k >= 0 && k < bins) out[k]! += secs;
    else off = Math.max(off, secs);
  }
  const most = Math.max(off, ...out);
  return most > 0 ? out.map((x) => x / most) : out;
}
