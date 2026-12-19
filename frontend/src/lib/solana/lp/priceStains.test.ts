import { describe, expect, it } from 'vitest';
import { decodeObservationState, type ObservationStateView } from './ownPrice';
import { poolStays, stains, staysEnds, type PriceStays } from './priceStains';
import { buildPool, keyStartingWith, observationBytes, viewOf } from './testkit.fixture';
import type { PoolView } from './poolFinder';

const SOL = 10n ** 9n;
const TOK = 10n ** 6n;
const Q32 = 1n << 32n;

/**
 * A pool's record as the program writes it (states/oracle.rs `update`, line for line): at each swap the
 * price BEFORE it, times the seconds since the last one, joins the sum; a new slot at most every 15 s.
 */
function recordOf(swaps: { at: number; coin: bigint; token: bigint }[], coinIs0: boolean): Pick<ObservationStateView, 'initialized' | 'index' | 'observations' | 'lastUpdate'> {
  const observations = Array.from({ length: 100 }, () => ({ blockTimestamp: 0n, cumulative0: 0n, cumulative1: 0n }));
  let index = 0;
  let lastUpdate = 0n;
  swaps.forEach((s, i) => {
    const now = BigInt(s.at);
    if (i === 0) {
      observations[0] = { blockTimestamp: now, cumulative0: 0n, cumulative1: 0n };
      lastUpdate = now;
      return;
    }
    // The reserves as they stood since the last swap.
    const [r0, r1] = coinIs0 ? [s.coin, s.token] : [s.token, s.coin];
    const last = observations[index]!;
    const dt = now - lastUpdate;
    const next = { blockTimestamp: now, cumulative0: last.cumulative0 + ((r1 * Q32) / r0) * dt, cumulative1: last.cumulative1 + ((r0 * Q32) / r1) * dt };
    if (now - last.blockTimestamp < 15n) observations[index] = { ...next, blockTimestamp: last.blockTimestamp };
    else observations[(index = (index + 1) % 100)] = next;
    lastUpdate = now;
  });
  return { initialized: true, index, observations, lastUpdate };
}

/** A pool at 2 SOL to 1,000 tokens now (0.002 a token), whose record holds `swaps`. The mint's first byte picks its side. */
function pool(first: number, swaps: Parameters<typeof recordOf>[0]): PoolView {
  const b = buildPool({ plain: true, mint: keyStartingWith(first), configIndex: 1, quoteReserve: 2n * SOL, tokenReserve: 1_000n * TOK });
  const base = decodeObservationState(observationBytes({ pool: b.address, lastUpdate: 1n }))!;
  const coinIs0 = first > 6;
  return viewOf(b, { sol: 2n * SOL, tok: 1_000n * TOK, history: { kind: 'ok', obs: { ...base, ...recordOf(swaps, coinIs0) } } });
}
const at = (coin: number, when: number) => ({ at: when, coin: BigInt(coin) * SOL, token: 1_000n * TOK });

describe('where a price has been, from the pool’s own record', () => {
  // First byte 1 sorts before wrapped SOL's 6, 200 after it: the token is the pool's first coin, then its second.
  it.each([['the token first', 1], ['the coin first', 200]])('each price, for as long as it stood (%s)', (_n, first) => {
    // 1 SOL held for an hour, then 4 SOL for ten minutes, then 2 SOL (now) for a day.
    const view = pool(first, [at(9, 1_000), at(1, 4_600), at(4, 5_200)]);
    expect(view.quoteIsToken0).toBe(first > 6);
    const s = poolStays(view, 5_200n + 86_400n)!;
    expect(s.since).toBe(1_000);
    expect(s.stays.map((x) => x.secs)).toEqual([3_600, 600, 86_400]);
    s.stays.forEach((x, i) => expect(x.price).toBeCloseTo([0.001, 0.004, 0.002][i]!, 8));
  });

  it('two swaps inside one 15 second slot do not bend the price: the record holds its own time', () => {
    // The slot opened at 1,000 runs on to 1,014 at the same price, and the next one opens at 1,030: the clock
    // between the slots says 30 seconds, the sum holds 16.
    const view = pool(1, [at(9, 1_000), at(3, 1_014), at(3, 1_030)]);
    const { stays } = poolStays(view, null)!;
    expect(stays).toHaveLength(1);
    expect(stays[0]!.price).toBeCloseTo(0.003, 8);
  });

  it('a record that has gone round its 100 slots is read from the oldest it still holds, in order', () => {
    // 130 swaps a minute apart, each minute dearer than the last: the first 30 are written over.
    const view = pool(1, Array.from({ length: 130 }, (_, i) => at(i + 1, 1_000 + i * 60)));
    const s = poolStays(view, null)!;
    expect(s.since).toBe(1_000 + 30 * 60);
    expect(s.stays).toHaveLength(99);
    expect(s.stays[0]!.price).toBeCloseTo(0.032, 6);
    expect(s.stays[98]!.price).toBeCloseTo(0.13, 6);
  });

  it('without the chain’s clock the price now leaves no stain, since nobody can say how long it has stood', () => {
    expect(poolStays(pool(1, [at(9, 1_000), at(1, 4_600)]), null)!.stays).toHaveLength(1);
  });

  it('nothing for a record that was not read, or a pool nobody has traded', () => {
    const b = buildPool({ plain: true, mint: keyStartingWith(1), quoteReserve: SOL, tokenReserve: TOK });
    expect(poolStays(viewOf(b, { sol: SOL, tok: TOK }), 9n)).toBeNull();
    const obs = decodeObservationState(observationBytes({ pool: b.address, initialized: false }))!;
    expect(poolStays(viewOf(b, { sol: SOL, tok: TOK, history: { kind: 'ok', obs } }), 9n)).toBeNull();
  });
});

describe('the stains on a wall', () => {
  const s = (stays: PriceStays['stays']): PriceStays => ({ stays, since: 0 });

  it('the longest stay is the darkest, the rest by their share of it, on a log scale', () => {
    // 1 to 16 over four marks: each mark is one doubling.
    expect(stains(s([{ price: 1.5, secs: 50 }, { price: 3, secs: 100 }, { price: 1.2, secs: 25 }, { price: 12, secs: 10 }]), 1, 16, 4)).toEqual([0.75, 1, 0, 0.1]);
  });

  it('a stay off the wall marks nothing and is not forgotten: what is on the wall stays faint', () => {
    expect(stains(s([{ price: 100, secs: 900 }, { price: 1.5, secs: 90 }]), 1, 4, 2)).toEqual([0.1, 0]);
  });

  it('a wall with no width is bare', () => {
    expect(stains(s([{ price: 1, secs: 9 }]), 2, 2, 3)).toEqual([0, 0, 0]);
    expect(staysEnds(s([{ price: 3, secs: 1 }, { price: 1, secs: 1 }]))).toEqual({ lo: 1, hi: 3 });
  });
});
