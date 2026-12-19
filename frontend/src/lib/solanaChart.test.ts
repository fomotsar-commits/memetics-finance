// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  parseOhlcvList,
  topPoolAddress,
  linePath,
  areaPath,
  rangeChangePct,
  formatChartPrice,
  shoreline,
  yourTrades,
  type OhlcvPoint,
  type ShoreTrade,
} from './solanaChart';

// GT returns rows [ts, open, high, low, close, volume], NEWEST FIRST.
const NEWEST_FIRST_FIXTURE = [
  [3000, 1.0, 1.2, 0.9, 1.1, 500],
  [2000, 0.9, 1.0, 0.8, 1.0, 400],
  [1000, 0.8, 0.9, 0.7, 0.9, 300],
];

describe('parseOhlcvList', () => {
  it('parses valid rows and sorts ASCENDING from a newest-first payload', () => {
    expect(parseOhlcvList(NEWEST_FIRST_FIXTURE)).toEqual([
      { ts: 1000, close: 0.9, high: 0.9, low: 0.7 },
      { ts: 2000, close: 1.0, high: 1.0, low: 0.8 },
      { ts: 3000, close: 1.1, high: 1.2, low: 0.9 },
    ]);
  });

  it('drops garbage rows instead of zero-filling them', () => {
    const dirty = [
      [2000, 1, 1, 1, 2.5, 10], // valid
      'not-a-row', // not an array
      null,
      [1000, 1, 1, 1, '3', 10], // close is a string
      [NaN, 1, 1, 1, 4, 10], // non-finite ts
      [4000, 1, 1, 1, Infinity, 10], // non-finite close
      [3000], // too short — close missing
      [1500, 1, 1, 1, 1.5, 10], // valid
    ];
    expect(parseOhlcvList(dirty)).toEqual([
      { ts: 1500, close: 1.5, high: 1.5, low: 1 },
      { ts: 2000, close: 2.5, high: 2.5, low: 1 },
    ]);
  });

  it('returns [] for a non-array payload', () => {
    expect(parseOhlcvList(undefined)).toEqual([]);
    expect(parseOhlcvList(null)).toEqual([]);
    expect(parseOhlcvList({ ohlcv_list: [] })).toEqual([]);
    expect(parseOhlcvList('[]')).toEqual([]);
  });
});

describe('topPoolAddress', () => {
  it('takes the FIRST pool and strips the solana_ prefix', () => {
    const raw = {
      data: [
        { id: 'solana_PoolAddr111', type: 'pool' },
        { id: 'solana_PoolAddr222', type: 'pool' },
      ],
    };
    expect(topPoolAddress(raw)).toBe('PoolAddr111');
  });

  it('returns null when the token has no pools or the payload is malformed', () => {
    expect(topPoolAddress({ data: [] })).toBeNull();
    expect(topPoolAddress({})).toBeNull();
    expect(topPoolAddress(null)).toBeNull();
    expect(topPoolAddress({ data: [{ notId: 'x' }] })).toBeNull();
    expect(topPoolAddress({ data: [{ id: 42 }] })).toBeNull();
    expect(topPoolAddress({ data: [{ id: 'solana_' }] })).toBeNull(); // empty after strip
  });
});

describe('linePath', () => {
  // closes [1, 3, 2] into a 100×50 box with 4px padding:
  //   x: 4, 50, 96
  //   y: min(1) → 46 (bottom pad), max(3) → 4 (top pad), 2 → 25 (midpoint)
  const PTS: OhlcvPoint[] = [
    { ts: 1, close: 1 },
    { ts: 2, close: 3 },
    { ts: 3, close: 2 },
  ];

  it('maps a known 3-point fixture exactly (y-inverted, 4px padded)', () => {
    expect(linePath(PTS, 100, 50)).toBe('M 4 46 L 50 4 L 96 25');
  });

  it('stays inside the padded box for every point', () => {
    const path = linePath(PTS, 100, 50);
    const coords = [...path.matchAll(/[ML] ([\d.]+) ([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(coords).toHaveLength(3);
    for (const [x, y] of coords) {
      expect(x).toBeGreaterThanOrEqual(4);
      expect(x).toBeLessThanOrEqual(96);
      expect(y).toBeGreaterThanOrEqual(4);
      expect(y).toBeLessThanOrEqual(46);
    }
  });

  it('returns "" for empty input', () => {
    expect(linePath([], 100, 50)).toBe('');
  });

  it('draws a centered flat line for a constant-price series (no divide-by-zero)', () => {
    const flat: OhlcvPoint[] = [
      { ts: 1, close: 5 },
      { ts: 2, close: 5 },
    ];
    expect(linePath(flat, 100, 50)).toBe('M 4 25 L 96 25');
  });

  it('draws a full-width flat line for a single point', () => {
    expect(linePath([{ ts: 1, close: 7 }], 100, 50)).toBe('M 4 25 L 96 25');
  });
});

describe('areaPath', () => {
  it('closes the line path down to the bottom edge', () => {
    const pts: OhlcvPoint[] = [
      { ts: 1, close: 1 },
      { ts: 2, close: 3 },
      { ts: 3, close: 2 },
    ];
    expect(areaPath(pts, 100, 50)).toBe('M 4 46 L 50 4 L 96 25 L 96 50 L 4 50 Z');
  });

  it('returns "" when there is nothing to draw', () => {
    expect(areaPath([], 100, 50)).toBe('');
  });
});

describe('rangeChangePct', () => {
  it('is last close vs first close, in percent', () => {
    const pts: OhlcvPoint[] = [
      { ts: 1, close: 100 },
      { ts: 2, close: 90 },
      { ts: 3, close: 110 },
    ];
    expect(rangeChangePct(pts)).toBeCloseTo(10, 10);
  });

  it('handles a drop as a negative percent', () => {
    const pts: OhlcvPoint[] = [
      { ts: 1, close: 4 },
      { ts: 2, close: 3 },
    ];
    expect(rangeChangePct(pts)).toBeCloseTo(-25, 10);
  });

  it('returns null on <2 points or a zero first close', () => {
    expect(rangeChangePct([])).toBeNull();
    expect(rangeChangePct([{ ts: 1, close: 1 }])).toBeNull();
    expect(rangeChangePct([{ ts: 1, close: 0 }, { ts: 2, close: 1 }])).toBeNull();
  });
});

describe('formatChartPrice', () => {
  it('keeps significant digits on sub-cent prices — never "$0.00" for a real price', () => {
    expect(formatChartPrice(0.00001234)).toBe('$0.00001234');
    expect(formatChartPrice(0.00001234)).not.toBe('$0.00');
    expect(formatChartPrice(0.5)).toBe('$0.5');
  });

  it('renders $1+ prices as plain 2-decimal figures', () => {
    expect(formatChartPrice(1.5)).toBe('$1.50');
    expect(formatChartPrice(1234.567)).toBe('$1,234.57');
  });

  it('renders non-finite input as an em dash, and zero as $0.00', () => {
    expect(formatChartPrice(NaN)).toBe('—');
    expect(formatChartPrice(Infinity)).toBe('—');
    expect(formatChartPrice(0)).toBe('$0.00');
  });
});

describe('parseOhlcvList: a candle’s high and low', () => {
  it('kept when sent, never past the close, and left out when not a number', () => {
    expect(parseOhlcvList([[1, 1, 0.5, 2, 1.5, 0]])).toEqual([{ ts: 1, close: 1.5, high: 1.5, low: 1.5 }]);
    expect(parseOhlcvList([[1, 1, 'x', null, 1.5, 0]])).toEqual([{ ts: 1, close: 1.5 }]);
  });
});

describe('topPoolAddress: the coin’s own chart', () => {
  const pool = (id: string, base: string) => ({ id: `solana_${id}`, relationships: { base_token: { data: { id: `solana_${base}` } } } });
  it('the top pool where the coin is the base coin, since a pool’s candles are its base coin’s price', () => {
    const raw = { data: [pool('P1', 'SOLmint'), pool('P2', 'COIN'), pool('P3', 'COIN')] };
    expect(topPoolAddress(raw, 'COIN')).toBe('P2');
    expect(topPoolAddress(raw)).toBe('P1');
  });
  it('none where it is the base coin: no chart, rather than another coin’s price under its name', () => {
    expect(topPoolAddress({ data: [pool('P1', 'SOLmint')] }, 'COIN')).toBeNull();
  });
  it('a payload that names no base coins keeps the first pool', () => {
    expect(topPoolAddress({ data: [{ id: 'solana_P1' }] }, 'COIN')).toBe('P1');
  });
});

describe('the shoreline', () => {
  const ME = 'Wa11et1111111111111111111111111111111111111';
  const COIN = 'Coin111111111111111111111111111111111111111';
  const trade = (over: Partial<ShoreTrade>): ShoreTrade => ({
    at: '2026-12-17T12:00:00Z', wallet: ME, usd: 10,
    fromTokenAddress: 'So11111111111111111111111111111111111111112', toTokenAddress: COIN,
    fromTokenAmount: '0.05', toTokenAmount: '1000', ...over,
  });
  const T = Date.parse('2026-12-17T12:00:00Z') / 1000;

  it('your trades: yours only, this coin only, in the window, priced from their own legs', () => {
    const got = yourTrades([
      trade({}),
      trade({ wallet: 'Someone111111111111111111111111111111111111' }),
      trade({ wallet: ME.toLowerCase() }),
      trade({ fromTokenAddress: COIN, toTokenAddress: 'So11111111111111111111111111111111111111112', fromTokenAmount: '500', toTokenAmount: '0.02', usd: 4, at: '2026-12-17T12:30:00Z' }),
      trade({ toTokenAddress: 'Other11111111111111111111111111111111111111' }),
      trade({ at: '2026-12-17T08:00:00Z' }),
      trade({ usd: null, at: '2026-12-17T11:00:00Z' }),
    ], ME, COIN, T - 3 * 3600, T + 3600);
    expect(got).toEqual([
      { ts: T - 3600, side: 'buy', amount: 1000, price: null },
      { ts: T, side: 'buy', amount: 1000, price: 0.01 },
      { ts: T + 1800, side: 'sell', amount: 500, price: 0.008 },
    ]);
    expect(yourTrades([trade({})], '', COIN, 0, 2 * T)).toEqual([]);
  });

  const PTS: OhlcvPoint[] = [
    { ts: 100, close: 2, high: 3, low: 1.5 },
    { ts: 200, close: 2.5, high: 2.6, low: 2 },
    { ts: 300, close: 2.2 },
  ];

  it('tide marks at the window’s own high and low, with room above and a floor below', () => {
    const s = shoreline(PTS, [], 320, 120)!;
    expect(s.high.value).toBe(3);
    expect(s.low.value).toBe(1.5);
    expect(s.high.at).toBeGreaterThan(0);
    expect(s.low.at).toBeLessThan(1);
    expect(s.high.at).toBeLessThan(s.low.at);
    expect(s.water.endsWith('Z')).toBe(true);
    expect(s.surface.startsWith('M 4 ')).toBe(true);
  });

  it('a post stands as high as its price; a price not told stands to the water, dashed', () => {
    const s = shoreline(PTS, [
      { ts: 150, side: 'buy', amount: 1, price: 2.25 },
      { ts: 250, side: 'sell', amount: 1, price: null },
      { ts: 50, side: 'buy', amount: 1, price: 9 },
    ], 320, 120)!;
    expect(s.posts).toHaveLength(2);
    const [a, b] = s.posts;
    expect(a!.read).toBe(true);
    expect(a!.x).toBeCloseTo((4 + 0.25 * 312) / 320, 6);
    expect(b!.read).toBe(false);
    // To the water at its time: halfway from 2.5 to 2.2, as high as a post priced 2.35 would stand.
    const priced = shoreline(PTS, [{ ts: 250, side: 'sell', amount: 1, price: 2.35 }], 320, 120)!;
    expect(b!.top).toBeCloseTo(priced.posts[0]!.top, 9);
    expect(b!.top).toBeLessThan(s.low.at);
  });

  it('a post priced past the tide marks still fits in the box', () => {
    const s = shoreline(PTS, [{ ts: 200, side: 'buy', amount: 1, price: 5 }], 320, 120)!;
    expect(s.posts[0]!.top).toBeGreaterThan(0);
    expect(s.high.value).toBe(3);
  });

  it('nothing to draw', () => {
    expect(shoreline([], [], 320, 120)).toBeNull();
  });
});
