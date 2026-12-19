// A pool under its card: as deep as its dollars, hatched when they were not read, its past on the wall.
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { publishLiveList, type LiveList } from '../../../lib/solana/lp/livePools';
import { decodeObservationState } from '../../../lib/solana/lp/ownPrice';
import type { PoolView } from '../../../lib/solana/lp/poolFinder';
import { buildPool, key, observationBytes, viewOf } from '../../../lib/solana/lp/testkit.fixture';
import { WSOL_MINT } from '../../../lib/solana/lp/tokenSafety';
import { PoolDeep } from './PoolDeep';
import { setPriceSide } from './priceSide';

const SOL = 10n ** 9n;
const TOK = 10n ** 6n;
const MINT = key();
const Q32 = 1n << 32n;

/** 10 SOL and 10,000 tokens: 0.001 a token. `traded`: an hour before now its record opens, at that price ever since. */
function pool(o: { traded?: boolean; read?: boolean; sol?: bigint; tok?: bigint } = {}): PoolView {
  const sol = o.sol ?? 10n * SOL;
  const tok = o.tok ?? 10_000n * TOK;
  const b = buildPool({ plain: true, mint: MINT, configIndex: 1, quoteReserve: sol, tokenReserve: tok });
  if (o.read === false) return viewOf(b, { sol, tok });
  const bytes = o.traded === false
    ? observationBytes({ pool: b.address, initialized: false })
    : observationBytes({ pool: b.address, index: 1, lastUpdate: 1_766_003_600n, obs: [[0, 1_766_000_000n, 0n, 0n], [1, 1_766_003_600n, Q32 * 3_600n, Q32 * 3_600n]] });
  return viewOf(b, { sol, tok, history: { kind: 'ok', obs: decodeObservationState(bytes)! } });
}
const usd = (sol: number, token: number | null) => new Map<string, number>([[WSOL_MINT, sol], ...(token === null ? [] : [[MINT.toBase58(), token] as [string, number]])]);
const list = (next: Partial<LiveList>) => act(() => publishLiveList({ state: 'read', views: new Map(), usd: null, ...next }));
const draw = (view: PoolView, price: number | null = 0.001) =>
  render(<ul><PoolDeep view={view} price={price === null ? { state: 'empty-pool' } : { state: 'agrees', pool: price, reference: price * 1.01, against: 'outside', diff: -0.01 }} chainNow={1_766_010_000n} /></ul>);
const water = () => document.querySelector<HTMLElement>('.pdeep-water')!;

afterEach(() => {
  cleanup();
  act(() => {
    publishLiveList(null);
    setPriceSide('token');
  });
});

describe('a pool under its card', () => {
  it('is as deep as its dollars, with Jupiter’s line only in one that deep', () => {
    // 10 SOL at $250 and 10,000 tokens at $0.25: $5,000.
    list({ usd: usd(250, 0.25) });
    draw(pool());
    expect(screen.getByTestId('lp-pool-depth')).toHaveAttribute('data-depth', 'read');
    expect(water().style.height).toBe('250px');
    expect(screen.getByTestId('lp-pool-depth')).toHaveTextContent('$5,000 deep.');
    expect(document.querySelector('.pdeep-jup')).toHaveAttribute('data-t', '$4,000: about the size Jupiter looks for');
    list({ usd: usd(100, 0.1) });
    expect(water().style.height).toBe('100px');
    expect(document.querySelector('.pdeep-jup')).toBeNull();
  });

  it('a pool of a few dollars is a puddle, an empty one is dry', () => {
    list({ usd: usd(2, 0.002) });
    const { unmount } = draw(pool());
    expect(screen.getByTestId('lp-pool-depth')).toHaveTextContent('$40.00 deep. A puddle.');
    expect(water().style.height).toBe('2px');
    unmount();
    draw(pool({ sol: 0n, tok: 0n }), null);
    expect(screen.getByTestId('lp-pool-depth')).toHaveTextContent('Dry: nothing in it.');
    expect(water().style.height).toBe('0px');
  });

  it('still reading is said as that; a read that failed, or a coin with no price, is hatched and never a depth', () => {
    draw(pool());
    const box = screen.getByTestId('lp-pool-depth');
    expect(box).toHaveAttribute('data-depth', 'reading');
    expect(box).toHaveTextContent('Reading how deep it is…');
    expect(box.querySelector('.notread')).toBeNull();
    list({ state: 'unread' });
    expect(box).toHaveAttribute('data-depth', 'unread');
    expect(box.querySelector('.notread')).toHaveTextContent('Depth not read just now.');
    list({ usd: usd(250, null) });
    expect(box.querySelector('.notread')).toHaveTextContent('Depth not worked out: no dollar price for one of its coins.');
    expect(box).not.toHaveTextContent('$0');
  });

  it('the wall is stained since the record opens, clean with no trade, and hatched when it was not read', () => {
    const { unmount } = draw(pool());
    expect(screen.getByTestId('lp-pool-depth')).toHaveTextContent('Stains: where its price has been since 17 Dec. The darker, the longer.');
    expect(screen.getByTestId('price-stains')).toBeInTheDocument();
    unmount();
    const clean = draw(pool({ traded: false }));
    expect(screen.getByTestId('lp-pool-depth')).toHaveTextContent('No trade yet, so the wall is clean.');
    expect(screen.queryByTestId('price-stains')).toBeNull();
    clean.unmount();
    draw(pool({ read: false }));
    expect(screen.getByTestId('lp-pool-depth').querySelector('.notread')).toHaveTextContent('Where its price has been was not read.');
  });

  it('turned round with every other price: the ends swap, and the float crosses to the other side', () => {
    draw(pool());
    const ends = () => [...document.querySelectorAll('.pdeep-end')].map((e) => Number(e.getAttribute('data-t')!.replace(/,/g, '')));
    const float = () => parseFloat(screen.getByTestId('lp-pool-float').style.left);
    const [lo, hi] = ends();
    const was = float();
    expect(lo!).toBeLessThan(hi!);
    act(() => setPriceSide('coin'));
    expect(ends()[0]! * hi!).toBeCloseTo(1, 1);
    expect(ends()[0]!).toBeLessThan(ends()[1]!);
    expect(float()).toBeCloseTo(100 - was, 4);
  });
});
