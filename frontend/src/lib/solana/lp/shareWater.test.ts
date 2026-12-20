import { describe, expect, it } from 'vitest';
import { ledgerFigures, type LedgerEntry, type LedgerFigures } from './ledger';
import { isqrt } from './liquidityMath';
import { dripBetween, jarBrim, shareWater } from './shareWater';
import { decodeObservationState } from './ownPrice';
import { buildPool, key, observationBytes, viewOf } from './testkit.fixture';
import type { PoolView } from './poolFinder';

const SOL = 10n ** 9n;
const TOK = 10n ** 6n;
const MINT = key();
const ADDRESS = key();

/** One pool at a moment: its reserves, its shares, and when it was last traded (null: its record was not read). */
function pool(sol: bigint, tok: bigint, shares: bigint, traded: bigint | null, address = ADDRESS): PoolView {
  const b = buildPool({ plain: true, mint: MINT, address, configIndex: 1, quoteReserve: sol, tokenReserve: tok, lpSupply: shares });
  const obs = traded === null ? null : decodeObservationState(observationBytes({ pool: b.address, lastUpdate: traded }));
  return viewOf(b, { sol, tok, ...(obs ? { history: { kind: 'ok' as const, obs } } : {}) });
}

const entry = (kind: 'deposit' | 'withdrawal', lp: bigint, token: bigint, coin: bigint, lpBefore: bigint): LedgerEntry => ({ kind, signature: key().toBase58(), slot: 1, blockTime: 1, final: true, lp, token, coin, lpBefore });
function figures(entries: LedgerEntry[], view: PoolView, held: bigint): LedgerFigures {
  const r = ledgerFigures(entries, view, held);
  if (r.kind !== 'ok') throw new Error(r.kind);
  return r.figures;
}

// 100 shares over 100 SOL and 100,000 tokens (0.001 each); 10 of them cost 10 SOL and 10,000 tokens.
const S = isqrt(100n * SOL * 100_000n * TOK);
const START = pool(100n * SOL, 100_000n * TOK, S, 100n);
const MINE = S / 10n;
const IN = entry('deposit', MINE, 10_000n * TOK, 10n * SOL, 0n);
const sum = (s: { kept: number; fees: number }) => s.kept + s.fees;

describe('a share as water', () => {
  it('nothing has moved: the water fills its outline on both sides and no fee layer is drawn', () => {
    const w = shareWater(figures([IN], START, MINE), START)!;
    for (const side of [w.coin, w.token]) {
      expect(side.put).toBeCloseTo(1, 4);
      expect(side.kept).toBeCloseTo(1, 4);
      expect(side).toMatchObject({ fees: 0, out: 0 });
    }
    expect(w.feesIn).toBe(0n);
  });

  it('the price quadrupled: the water lies level while the outline steps, and the step is what holding would have kept', () => {
    // 200 SOL and 50,000 tokens: the same product, four times the price.
    const now = pool(200n * SOL, 50_000n * TOK, S, 200n);
    const f = figures([IN], now, MINE);
    const w = shareWater(f, now)!;
    // Put in, at the price now: 10 SOL beside tokens worth 40. There now: 20 and 20.
    expect(w.token.put).toBeCloseTo(1, 4);
    expect(w.coin.put).toBeCloseTo(0.25, 4);
    expect(sum(w.coin)).toBeCloseTo(0.5, 3);
    expect(sum(w.token)).toBeCloseTo(0.5, 3);
    // The areas are the ledger's own two sides: outline = held, water = there now.
    const ratio = (sum(w.coin) + sum(w.token)) / (w.coin.put + w.token.put);
    expect(ratio).toBeCloseTo(Number(f.nowAndOutWorth) / Number(f.holdWorth), 4);
  });

  it('fees are a layer of their own: half on each side, as much as the share grew', () => {
    // Trades left 2% more of each coin behind them.
    const now = pool(102n * SOL, 102_000n * TOK, S, 200n);
    const f = figures([IN], now, MINE);
    const w = shareWater(f, now)!;
    expect(f.growth).toMatchObject({ kind: 'amount' });
    expect(Number(w.feesIn) / 1e9).toBeCloseTo(0.4, 4);
    expect(w.coin.fees).toBeCloseTo(0.2 / 10.2, 4);
    expect(w.coin.fees).toBe(w.token.fees);
    expect(sum(w.coin)).toBeCloseTo(1, 4);
  });

  it('what was taken out is drawn apart, and fees a claim took out are no longer in the tank', () => {
    const grown = pool(102n * SOL, 102_000n * TOK, S, 200n);
    const claim = figures([IN], grown, MINE).claimShares;
    // The claim pays out just the growth; the pool keeps its price.
    const out = (claim * 102n * SOL) / S;
    const outTok = (claim * 102_000n * TOK) / S;
    const after = pool(102n * SOL - out, 102_000n * TOK - outTok, S - claim, 200n);
    const f = figures([entry('withdrawal', claim, outTok, out, MINE), IN], after, MINE - claim);
    const w = shareWater(f, after)!;
    expect(f.growth).toMatchObject({ kind: 'amount' });
    expect(w.feesIn).toBe(0n);
    expect(w.coin.out).toBeCloseTo(0.2 / 10.2, 3);
    expect(w.coin.kept + w.coin.out).toBeCloseTo(1, 3);
  });

  it('a half taken out at a high price and a price since fallen: the tallest column still fits the tank', () => {
    // At four times the price half the share was 10 SOL and 2,500 tokens; back at the first price 5 and 5,000 are left.
    const after = pool(95n * SOL, 95_000n * TOK, S - MINE / 2n, 300n);
    const f = figures([entry('withdrawal', MINE / 2n, 2_500n * TOK, 10n * SOL, MINE), IN], after, MINE - MINE / 2n);
    const w = shareWater(f, after)!;
    for (const side of [w.coin, w.token]) expect(Math.max(side.put, sum(side) + side.out)).toBeLessThanOrEqual(1.000001);
    expect(sum(w.coin) + w.coin.out).toBeCloseTo(1, 5);
    expect(w.coin.out).toBeCloseTo(2 / 3, 3);
  });

  it('nothing to draw in a pool with nothing in it', () => {
    expect(shareWater(figures([IN], START, MINE), { ...START, tokenReserve: 0n })).toBeNull();
  });
});

describe('the jar', () => {
  it('a trade drips your part of what it left behind', () => {
    const was = pool(102n * SOL, 102_000n * TOK, S, 200n);
    expect(Number(dripBetween(START, was, MINE)) / 1e9).toBeCloseTo(0.4, 5);
    expect(dripBetween(START, was, MINE * 2n) / 2n - dripBetween(START, was, MINE)).toBeLessThanOrEqual(1n);
  });

  it('someone else’s deposit, a token sent in, an older read, another pool or a record not read drip nothing', () => {
    // Twice the pool, the same trade time: more water, no trade.
    expect(dripBetween(START, pool(200n * SOL, 200_001n * TOK, 2n * S, 100n), MINE)).toBe(0n);
    expect(dripBetween(START, pool(120n * SOL, 100_000n * TOK, S, 100n), MINE)).toBe(0n);
    expect(dripBetween(START, pool(102n * SOL, 102_000n * TOK, S, 99n), MINE)).toBe(0n);
    expect(dripBetween(START, pool(102n * SOL, 102_000n * TOK, S, null), MINE)).toBe(0n);
    expect(dripBetween(START, pool(102n * SOL, 102_000n * TOK, S, 200n, key()), MINE)).toBe(0n);
  });

  it('a trade that only moved the price, with a deposit beside it, drips no more than it left', () => {
    // Four times the price on the same product: nothing was left behind.
    expect(dripBetween(START, pool(200n * SOL, 50_000n * TOK, S, 200n), MINE)).toBe(0n);
  });

  it('its brim is the next round figure, with room over what is in it', () => {
    expect([0n, 1n, 95n, 100n, 123n, 190n, 460n, 999n].map(jarBrim)).toEqual([1n, 2n, 200n, 200n, 200n, 500n, 1_000n, 2_000n]);
    for (const x of [7n, 91n, 181n, 4_501n, 9_001n]) expect((x * 10n) / jarBrim(x)).toBeLessThanOrEqual(9n);
  });
});
