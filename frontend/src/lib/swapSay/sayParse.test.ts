import { describe, expect, it } from 'vitest';
import { parseSay, type SayCoin } from './sayParse';

const SOL: SayCoin = { mint: 'So11111111111111111111111111111111111111112', symbol: 'SOL' };
const USDC: SayCoin = { mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' };
const BAYLA: SayCoin = { mint: 'BAYLA1111111111111111111111111111111111111', symbol: 'BAYLA' };
const BIG: SayCoin = { mint: 'BIGBRAIN11111111111111111111111111111111111', symbol: 'BIG BRAIN' };
const COINS = [SOL, USDC, BAYLA, BIG];

const fill = (t: string, coins: readonly SayCoin[] = COINS) => {
  const r = parseSay(t, coins);
  if (r.kind !== 'fill') throw new Error(`refused "${t}": ${r.why}`);
  return r;
};
const why = (t: string, coins: readonly SayCoin[] = COINS) => {
  const r = parseSay(t, coins);
  if (r.kind !== 'refuse') throw new Error(`filled "${t}"`);
  return r.why;
};

describe('parseSay: what a line fills', () => {
  it('the owner’s own example', () => {
    expect(fill('buy 0.2 sol of bayla')).toEqual({ kind: 'fill', pay: SOL, buy: BAYLA, amount: '0.2', usd: false, all: false, note: null });
  });

  it('reads the ways people say a swap', () => {
    for (const t of ['buy bayla with 0.2 sol', 'buy bayla for 0.2 SOL', 'swap 0.2 sol to bayla', '0.2 sol → bayla', '0.2sol to bayla', 'trade 0.2 sol for bayla', 'i want to buy 0.2 sol worth of bayla', 'Buy 0.2 SOL of $BAYLA please']) {
      const r = fill(t);
      expect([r.pay?.symbol, r.buy?.symbol, r.amount], t).toEqual(['SOL', 'BAYLA', '0.2']);
    }
  });

  it('dollars', () => {
    expect(fill('buy $20 of bayla')).toMatchObject({ pay: null, buy: BAYLA, amount: '20', usd: true });
    expect(fill('buy 20 dollars of bayla')).toMatchObject({ pay: null, buy: BAYLA, amount: '20', usd: true });
    expect(fill('buy bayla with $20')).toMatchObject({ pay: null, buy: BAYLA, amount: '20', usd: true });
    expect(fill('buy 20 dollars worth of bayla')).toMatchObject({ pay: null, buy: BAYLA, amount: '20', usd: true });
  });

  it('dollars of a named coin: that coin, paid by its dollar value', () => {
    expect(fill('buy $20 sol of bayla')).toMatchObject({ pay: SOL, buy: BAYLA, amount: '20', usd: true });
    expect(fill('swap $20 usdc for bayla')).toMatchObject({ pay: USDC, buy: BAYLA, amount: '20', usd: true });
    expect(fill('sell $20 of bayla for sol')).toMatchObject({ pay: BAYLA, buy: SOL, amount: '20', usd: true });
    expect(fill('buy bayla with $20 of sol')).toMatchObject({ pay: SOL, buy: BAYLA, amount: '20', usd: true });
    expect(fill('sell 1000 of bayla')).toMatchObject({ pay: BAYLA, buy: null, amount: '1000', usd: false });
  });

  it('selling: the coin bought is left to the form unless named', () => {
    expect(fill('sell 1000 bayla')).toMatchObject({ pay: BAYLA, buy: null, amount: '1000' });
    expect(fill('sell 1k bayla for usdc')).toMatchObject({ pay: BAYLA, buy: USDC, amount: '1000' });
    expect(fill('sell all bayla')).toMatchObject({ pay: BAYLA, buy: null, amount: null, all: true });
    expect(fill('sell max bayla to sol')).toMatchObject({ pay: BAYLA, buy: SOL, all: true });
  });

  it('a coin alone, or a pair with no amount', () => {
    expect(fill('buy bayla')).toMatchObject({ pay: null, buy: BAYLA, amount: null, note: null });
    expect(fill('sol to usdc')).toMatchObject({ pay: SOL, buy: USDC, amount: null });
  });

  it('an amount of the coin bought is not put in the pay box', () => {
    const r = fill('buy 100 bayla');
    expect(r).toMatchObject({ buy: BAYLA, amount: null });
    expect(r.note).toMatch(/what you pay/);
    expect(fill('buy 1m bayla with sol')).toMatchObject({ pay: SOL, buy: BAYLA, amount: null });
  });

  it('a two-word ticker, and plain amounts back in the form’s shape', () => {
    expect(fill('buy 0.5 sol of big brain')).toMatchObject({ buy: BIG, amount: '0.5' });
    expect(fill('swap .5 sol to bayla').amount).toBe('0.5');
    expect(fill('swap 5. sol to bayla').amount).toBe('5');
    expect(fill('sell 2.5m bayla').amount).toBe('2500000');
    expect(fill('buy 1 solana of bayla').pay).toEqual(SOL);
  });
});

describe('parseSay: what it refuses, rather than guess', () => {
  it('a coin the site does not list, by name', () => {
    expect(why('buy 0.2 sol of wif')).toMatch(/wif.*not a coin listed/);
  });

  it('two listed coins with one ticker', () => {
    const fake: SayCoin = { mint: 'FAKE11111111111111111111111111111111111111', symbol: 'bayla' };
    expect(why('buy 0.2 sol of bayla', [...COINS, fake])).toMatch(/Two coins here are called BAYLA/);
  });

  it('a number with a comma, either way it could be read', () => {
    expect(why('sell 1,000 bayla')).toMatch(/without a comma/);
    expect(why('buy 0,2 sol of bayla')).toMatch(/without a comma/);
  });

  it('the same coin both sides, half a trade, or two trades', () => {
    expect(why('swap 1 sol to sol')).toMatch(/two different coins/);
    expect(why('swap 1 sol')).toMatch(/what to swap it to/);
    expect(why('buy 1 sol of bayla and 1 usdc of bayla')).toMatch(/One trade at a time/);
    expect(why('buy $20 of')).toMatch(/which coin to buy/);
    expect(why('buy bayla with 20')).toMatch(/which coin to pay with/);
    expect(why('buy $20 0.2 sol of bayla')).toMatch(/One amount at a time/);
    expect(why('sell all 20 bayla')).toMatch(/One amount at a time/);
    expect(why('')).toMatch(/Try: buy 0.2 sol of bayla/);
    expect(why('buy')).toMatch(/Try/);
  });

  it('words from the language’s own plumbing are words, not commands', () => {
    expect(why('constructor 1 sol to bayla')).toMatch(/constructor.*not a coin/);
    expect(why('buy 1 sol tostring bayla')).toMatch(/tostring.*not a coin/);
  });

  it('a zero or a non-number is not an amount', () => {
    expect(why('swap 0 sol to bayla')).toMatch(/0.*not a coin/);
  });
});
