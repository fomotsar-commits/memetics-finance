import { priceAtTick, priceNumber, type Pair } from './rangeMath';
import type { ObservationStateView } from './program';
import type { PriceStays, Stay } from '../lp/priceStains';

/**
 * A range pool's own price record as stays (lp/priceStains.ts): where its price has been, and for how
 * long. The program sums the tick, the price's logarithm, over time, a slot at most every 15 seconds
 * (states/oracle.rs), so a stretch between two slots gives its average tick; the last one is the tick
 * now, up to the chain's clock. Null: not read, or nothing traded yet.
 */
export function rangeStays(record: ObservationStateView | null | undefined, pair: Pair, tickNow: number, chainNow: bigint | null): PriceStays | null {
  if (!record?.initialized) return null;
  const n = record.observations.length;
  const ring = Array.from({ length: n }, (_, k) => record.observations[(record.observationIndex + 1 + k) % n]!).filter((o) => o.blockTimestamp > 0);
  const last = ring[ring.length - 1];
  if (!last) return null;
  const stays: Stay[] = [];
  const add = (tick: number, secs: number) => {
    const price = priceNumber(priceAtTick(pair, Math.round(tick)));
    if (secs > 0 && Number.isFinite(price) && price > 0) stays.push({ price, secs });
  };
  for (let i = 1; i < ring.length; i++) {
    const secs = ring[i]!.blockTimestamp - ring[i - 1]!.blockTimestamp;
    if (secs > 0) add(Number(BigInt.asIntN(64, ring[i]!.tickCumulative - ring[i - 1]!.tickCumulative)) / secs, secs);
  }
  if (chainNow !== null) add(tickNow, Number(chainNow) - last.blockTimestamp);
  return stays.length ? { stays, since: ring[0]!.blockTimestamp } : null;
}
