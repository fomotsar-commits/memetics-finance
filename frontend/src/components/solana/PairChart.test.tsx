import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

/**
 * THE PRICE AS A SHORELINE (owner's pick 31, 2026-12-16): the chart is water, the window's high
 * and low are tide marks, and the connected wallet's own trades in the chart's pool stand in it
 * as posts. Pinned here: the marks are the window's own figures; the posts are this wallet's
 * trades of this coin only; the wallet's address is never sent anywhere; and trades that could
 * not be read are said to be not read, never drawn as none.
 */

vi.mock('../ui/CardArt', () => ({ CardArt: () => null }));

const ME = 'Wa11et1111111111111111111111111111111111111';
const COIN = 'Coin111111111111111111111111111111111111111';
const SOL = 'So11111111111111111111111111111111111111112';
const NOW = Math.floor(Date.now() / 1000);

const h = vi.hoisted(() => ({ trades: 'ok' as 'ok' | 'fail', urls: [] as string[] }));

const trade = (at: number, wallet: string, buy: boolean, coinAmt: string, usd: string) => ({
  attributes: {
    block_timestamp: new Date(at * 1000).toISOString(), kind: buy ? 'buy' : 'sell', tx_hash: `tx${at}${wallet.slice(0, 3)}`, tx_from_address: wallet,
    from_token_address: buy ? SOL : COIN, to_token_address: buy ? COIN : SOL,
    from_token_amount: buy ? '0.1' : coinAmt, to_token_amount: buy ? coinAmt : '0.1', volume_in_usd: usd, block_number: 1,
  },
});

function reply(url: string): unknown {
  const path = decodeURIComponent(new URL(url, 'https://x.test').searchParams.get('path') ?? url);
  if (path.includes('/tokens/')) {
    return { data: [
      { id: 'solana_QuotePool', relationships: { base_token: { data: { id: `solana_${SOL}` } } } },
      { id: 'solana_BasePool', relationships: { base_token: { data: { id: `solana_${COIN}` } } } },
    ] };
  }
  if (path.includes('/ohlcv/')) {
    // Newest first, as GeckoTerminal sends them: [ts, open, high, low, close, volume].
    return { data: { attributes: { ohlcv_list: [
      [NOW - 600, 0.011, 0.013, 0.010, 0.012, 1],
      [NOW - 3600, 0.010, 0.011, 0.008, 0.010, 1],
      [NOW - 7200, 0.009, 0.010, 0.009, 0.009, 1],
    ] } } };
  }
  if (path.includes('/trades')) {
    return { data: [
      trade(NOW - 1800, ME, true, '1000', '10'),
      trade(NOW - 900, ME, false, '500', '6'),
      trade(NOW - 1200, 'Someone111111111111111111111111111111111111', true, '9', '1'),
    ] };
  }
  return {};
}

beforeEach(() => {
  h.trades = 'ok';
  h.urls = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    h.urls.push(url);
    if (url.includes('trades') && h.trades === 'fail') return new Response('nope', { status: 500 });
    return new Response(JSON.stringify(reply(url)), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function open(wallet: string | null) {
  const { PairChart } = await import('./PairChart');
  render(<PairChart mint={COIN} symbol="COIN" wallet={wallet} />);
  fireEvent.click(screen.getByRole('button', { name: /COIN price chart/ }));
  await screen.findByTestId('pair-chart-shore');
}

describe('PairChart: the price as a shoreline', () => {
  it('drawn from the pool where the coin is the base coin, with the window’s high and low as tide marks', async () => {
    await open(null);
    expect(h.urls.some((u) => decodeURIComponent(u).includes('/pools/BasePool/ohlcv/'))).toBe(true);
    expect(h.urls.some((u) => decodeURIComponent(u).includes('/pools/QuotePool/'))).toBe(false);
    expect(document.querySelector('.shore-tide[data-k="high"]')).toHaveAttribute('data-t', 'day’s high $0.013');
    expect(document.querySelector('.shore-tide[data-k="low"]')).toHaveAttribute('data-t', 'low $0.008');
    expect(screen.getByRole('img')).toHaveAccessibleName(/COIN price, past day: high \$0\.013, low \$0\.008, now \$0\.012\./);
  });

  it('no wallet: no trades are asked for, and no posts', async () => {
    await open(null);
    // Give a read that should not happen the time a real one takes (the wallet test's read lands in this).
    await act(() => new Promise((r) => setTimeout(r, 1500)));
    expect(h.urls.some((u) => decodeURIComponent(u).includes('/ohlcv/')), 'the chart itself was read').toBe(true);
    expect(h.urls.some((u) => u.includes('trades'))).toBe(false);
    expect(document.querySelectorAll('.shore-post')).toHaveLength(0);
  });

  it('with a wallet: its own trades of this coin, as posts, and its address never leaves the page', async () => {
    await open(ME);
    await waitFor(() => expect(screen.getByTestId('pair-chart-posts')).toHaveTextContent('Posts: your 2 trades in this pool'));
    const posts = [...document.querySelectorAll('.shore-post')];
    expect(posts.map((p) => p.getAttribute('data-side'))).toEqual(['buy', 'sell']);
    expect(posts.every((p) => p.hasAttribute('data-read'))).toBe(true);
    expect(screen.getByRole('img')).toHaveAccessibleName(/Your trades: bought at \$0\.01, sold at \$0\.012\./);
    expect(h.urls.some((u) => u.includes(ME))).toBe(false);
    expect(h.urls.some((u) => decodeURIComponent(u).includes('/pools/BasePool/trades'))).toBe(true);
  });

  it('trades that could not be read are said to be not read, never drawn as none', async () => {
    h.trades = 'fail';
    await open(ME);
    await waitFor(() => expect(screen.getByTestId('pair-chart-posts')).toHaveTextContent('your trades not read'));
    expect(screen.getByTestId('pair-chart-posts')).not.toHaveTextContent(/None of your trades/);
  });
});
