import { describe, expect, it } from 'vitest';
import { DEEPEST_USD, poolDepth } from './poolDepth';
import { JUPITER_SIZE_USD } from './poolList';

describe('a pool is as deep as its money', () => {
  it('one scale for every pool: twice the money is twice the water, and a $50 pool is a puddle', () => {
    expect(poolDepth(6_449)!.px).toBeCloseTo(322.45, 6);
    expect(poolDepth(3_000)!.px).toBe(2 * poolDepth(1_500)!.px);
    expect(poolDepth(50)).toMatchObject({ px: 2.5, puddle: true, marks: [], jupiterPx: null });
    expect(poolDepth(100)!.puddle).toBe(false);
    expect(poolDepth(0)).toMatchObject({ px: 0, puddle: true });
  });

  it('marks each $1,000 down to the floor, never on top of another line or the floor’s own figure', () => {
    expect(poolDepth(6_449)!.marks).toEqual([{ usd: 1_000, px: 50 }, { usd: 2_000, px: 100 }, { usd: 3_000, px: 150 }, { usd: 5_000, px: 250 }, { usd: 6_000, px: 300 }]);
    expect(poolDepth(2_100)!.marks.map((m) => m.usd)).toEqual([1_000]);
  });

  it('draws Jupiter’s line only in a pool that deep', () => {
    expect(poolDepth(JUPITER_SIZE_USD)!.jupiterPx).toBe(JUPITER_SIZE_USD / 20);
    expect(poolDepth(JUPITER_SIZE_USD - 1)!.jupiterPx).toBeNull();
  });

  it('stops at the deepest drawing and says it was cut, keeping the true figure', () => {
    expect(poolDepth(50_000)).toMatchObject({ usd: 50_000, px: DEEPEST_USD / 20, cut: true });
    expect(poolDepth(DEEPEST_USD)!.cut).toBe(false);
  });

  it('is nothing for a figure that is not one', () => {
    expect(poolDepth(Number.NaN)).toBeNull();
    expect(poolDepth(-1)).toBeNull();
  });
});
