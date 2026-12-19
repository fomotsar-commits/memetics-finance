import { describe, expect, it } from 'vitest';
import { floatPlan, formDrip, formWheel, glassesOf, orderDrip, orderRate, otherFloats, wheelOf } from './machines';

describe('a limit floats', () => {
  it('no price typed: no float', () => {
    expect(floatPlan(1, null)).toEqual({ kind: 'none' });
    expect(floatPlan(1, 0)).toEqual({ kind: 'none' });
    expect(floatPlan(1, Number.NaN)).toEqual({ kind: 'none' });
  });

  it('a market not read: the float is drawn, the water is not', () => {
    expect(floatPlan(null, 2)).toEqual({ kind: 'unread', limit: 2 });
    expect(floatPlan(0, 2)).toEqual({ kind: 'unread', limit: 2 });
  });

  it('the water is the market; above, at or below it', () => {
    const up = floatPlan(100, 112);
    expect(up).toMatchObject({ kind: 'read', water: 0.5, side: 'above' });
    if (up.kind !== 'read') throw new Error();
    expect(up.gapPct).toBeCloseTo(12, 6);
    expect(up.float).toBeGreaterThan(0.5);
    const down = floatPlan(100, 90);
    expect(down).toMatchObject({ side: 'below' });
    if (down.kind !== 'read') throw new Error();
    expect(down.float).toBeLessThan(0.5);
    expect(floatPlan(100, 100.05)).toMatchObject({ side: 'at' });
  });

  it('10% reads the same at any price, and a far price stays on the drawing', () => {
    const a = floatPlan(0.00001, 0.000011);
    const b = floatPlan(5000, 5500);
    if (a.kind !== 'read' || b.kind !== 'read') throw new Error();
    expect(a.float).toBeCloseTo(b.float, 9);
    const far = floatPlan(1, 50);
    if (far.kind !== 'read') throw new Error();
    expect(far.float).toBeLessThanOrEqual(0.94);
    expect(far.float).toBeGreaterThan(0.8);
  });

  it('open orders share the form’s scale, and a far one widens it for both', () => {
    const alone = floatPlan(100, 110);
    const withFar = floatPlan(100, 110, [300]);
    if (alone.kind !== 'read' || withFar.kind !== 'read') throw new Error();
    expect(withFar.float).toBeLessThan(alone.float);
    const [h] = otherFloats(100, 110, [300]);
    expect(h).toBeGreaterThan(withFar.float);
    expect(otherFloats(null, 110, [300])).toEqual([]);
  });

  it('an order’s rate from its amounts, only with both decimals', () => {
    expect(orderRate('2000000000', '5000000', 9, 6)).toBeCloseTo(2.5, 9);
    expect(orderRate('2000000000', '5000000', null, 6)).toBeNull();
    expect(orderRate(undefined, '5000000', 9, 6)).toBeNull();
    expect(orderRate('0', '5000000', 9, 6)).toBeNull();
  });
});

describe('DCA drips', () => {
  it('the form: every drop still in the tap', () => {
    expect(formDrip(4)).toEqual({ drops: 4, fallen: 0, left: 4 });
  });

  it('a running order, from Jupiter’s own figures', () => {
    expect(orderDrip({ inDeposited: '400', inUsed: '200', inWithdrawn: '0', inAmountPerCycle: '100' })).toEqual({ drops: 4, fallen: 2, left: 2 });
    // A buy that spent a hair under its share still counts as one.
    expect(orderDrip({ inDeposited: '400', inUsed: '199', inAmountPerCycle: '100' })).toEqual({ drops: 4, fallen: 2, left: 2 });
    // Taken back: fewer left.
    expect(orderDrip({ inDeposited: '400', inUsed: '100', inWithdrawn: '200', inAmountPerCycle: '100' })).toEqual({ drops: 2, fallen: 1, left: 1 });
  });

  it('a figure not read is not an empty order', () => {
    expect(orderDrip({ inDeposited: '400', inAmountPerCycle: '100' })).toBeNull();
    expect(orderDrip({ inDeposited: '400', inUsed: '100', inAmountPerCycle: '0' })).toBeNull();
    expect(orderDrip({ inDeposited: 'x', inUsed: '100', inAmountPerCycle: '100' })).toBeNull();
    expect(orderDrip({ inDeposited: '100', inUsed: '400', inAmountPerCycle: '100' })).toBeNull();
  });
});

describe('VWAP turns a wheel', () => {
  it('one paddle a slice, turned by the slices filled', () => {
    const w = wheelOf([{ state: 'filled' }, { state: 'filled' }, { state: 'sending' }, { state: 'missed' }]);
    expect(w.paddles).toEqual(['filled', 'filled', 'sending', 'missed']);
    expect(w.turn).toBe(0.5);
    expect(wheelOf([]).turn).toBe(0);
    expect(formWheel(6)).toEqual({ paddles: Array(6).fill('waiting'), turn: 0 });
  });
});

describe('Buy all fills its glasses', () => {
  const rows = [
    { key: 'a', symbol: 'BAYLA', status: { tone: 'ok' as const } },
    { key: 'b', symbol: 'BOBO', status: { tone: 'busy' as const } },
    { key: 'c', symbol: 'SOY', status: { tone: 'warn' as const } },
    { key: 'd', symbol: 'BRAINLET', status: { tone: 'err' as const } },
    { key: 'e', symbol: 'RIZZ' },
  ];

  it('an even split: every glass to the line, each in its own state', () => {
    expect(glassesOf(rows, null, true).map((g) => [g.symbol, g.level, g.state])).toEqual([
      ['BAYLA', 1, 'bought'],
      ['BOBO', 1, 'pouring'],
      ['SOY', 1, 'unconfirmed'],
      ['BRAINLET', 1, 'failed'],
      ['RIZZ', 1, 'planned'],
    ]);
  });

  it('a split of your own: the largest share to the line, a coin given nothing set aside', () => {
    const g = glassesOf(rows, [50, 25, 25, 0, 0], true);
    expect(g.map((x) => x.level)).toEqual([1, 0.5, 0.5, 0, 0]);
    expect(g[3]!.state).toBe('out');
    expect(g[4]!.state).toBe('out');
    expect(glassesOf(rows, [0, 0, 0, 0, 0], true).every((x) => x.state === 'out')).toBe(true);
  });

  it('a note before anything was sent is still the plan', () => {
    expect(glassesOf([{ key: 'a', symbol: 'BAYLA', status: { tone: 'muted' } }], null, false)[0]!.state).toBe('planned');
  });

  it('busy before the order runs ("Comparing our pool…") is not pouring: nothing is being bought', () => {
    expect(glassesOf(rows, null, false)[1]!.state).toBe('planned');
    expect(glassesOf(rows, null, true)[1]!.state).toBe('pouring');
  });
});
