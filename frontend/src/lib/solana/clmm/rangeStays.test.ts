import { describe, expect, it } from 'vitest';
import type { ObservationStateView } from './program';
import { priceAtTick, priceNumber, type Pair } from './rangeMath';
import { rangeStays } from './rangeStays';
import { SOL_QUOTE } from '../lp/quotes';

const pair = (tokenIsToken0: boolean): Pair => ({ quote: SOL_QUOTE, tokenMint: 'x', tokenIsToken0, tokenDecimals: 6, quoteDecimals: 9, tickSpacing: 120 });

/** The ring as states/oracle.rs leaves it, its newest slot at `index`: each slot's sum is the last one's plus tick x seconds. */
function record(slots: { at: number; tick: number }[], index: number): ObservationStateView {
  const observations = Array.from({ length: 100 }, () => ({ blockTimestamp: 0, tickCumulative: 0n }));
  let sum = 0n;
  slots.forEach((s, i) => {
    if (i) sum += BigInt(s.tick) * BigInt(s.at - slots[i - 1]!.at);
    observations[(index - slots.length + 1 + i + 100) % 100] = { blockTimestamp: s.at, tickCumulative: BigInt.asIntN(64, sum) };
  });
  return { address: 'o', initialized: true, observationIndex: index, poolId: 'p', observations };
}

describe('where a range pool’s price has been', () => {
  it.each([true, false])('each stretch at its own tick, then the tick now to the chain’s clock, across the ring’s seam (token first: %s)', (first) => {
    const p = pair(first);
    const s = rangeStays(record([{ at: 100, tick: 0 }, { at: 400, tick: -600 }, { at: 460, tick: 1_200 }], 1), p, 240, 1_460n)!;
    expect(s.since).toBe(100);
    expect(s.stays.map((x) => x.secs)).toEqual([300, 60, 1_000]);
    s.stays.forEach((x, i) => expect(x.price).toBeCloseTo(priceNumber(priceAtTick(p, [-600, 1_200, 240][i]!)), 12));
  });

  it('nothing when it was not read or never traded', () => {
    expect(rangeStays(null, pair(true), 0, 9n)).toBeNull();
    expect(rangeStays({ ...record([{ at: 5, tick: 0 }], 0), initialized: false }, pair(true), 0, 9n)).toBeNull();
  });
});
