import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, configure } from '@testing-library/react';
import { PublicKey } from '@solana/web3.js';
import type { ReactNode } from 'react';

/**
 * SAY IT, IT FILLS (owner's pick 40, 2026-12-16), on the page itself: a line in words sets the
 * swap form's coins and amount, and nothing more. These pin what the form holds after a line,
 * that a line it does not understand changes nothing, and that nothing is ever sent by it.
 */

vi.setConfig({ testTimeout: 30_000 });
configure({ asyncUtilTimeout: 10_000 });

const USER = new PublicKey('5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9');

const h = vi.hoisted(() => ({ getQuote: vi.fn(), send: vi.fn(), sign: vi.fn() }));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock('../lib/analytics', () => ({ trackPageView: vi.fn() }));
vi.mock('../hooks/usePageTitle', () => ({ usePageTitle: vi.fn() }));
vi.mock('../components/ArtImg', () => ({ ArtImg: () => null }));
vi.mock('../components/ClockLine', () => ({ ClockLine: () => null }));
vi.mock('../components/swap/ChainSwitch', () => ({ ChainSwitch: () => null }));
vi.mock('../components/swap/SolanaRouteLine', () => ({ SolanaRouteLine: () => null }));
// The chart is drawn for the coin bought: it says which coin the form is buying.
vi.mock('../components/solana/PairChart', () => ({ PairChart: ({ symbol, wallet }: { symbol: string; wallet?: string | null }) => <p data-testid="buying" data-wallet={wallet ?? ''}>{symbol}</p> }));
vi.mock('../components/solana/TokenDetail', () => ({ TokenDetail: () => null }));
vi.mock('../components/solana/SolanaConnectButton', () => ({ SolanaConnectButton: () => null }));
vi.mock('../components/solana/SolanaProviders', () => ({ SolanaProviders: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock('../lib/solanaTokenList', async (orig) => ({
  ...(await orig<typeof import('../lib/solanaTokenList')>()),
  fetchTrending: vi.fn(async () => []),
}));
vi.mock('../lib/jupiter', async (orig) => ({
  ...(await orig<typeof import('../lib/jupiter')>()),
  getQuote: h.getQuote,
  getUsdPrices: vi.fn(async () => ({})),
  getShield: vi.fn(async () => ({})),
  getTriggerOrders: vi.fn(async () => []),
  getRecurringOrders: vi.fn(async () => []),
}));
const connection = {
  getBalance: async () => 5_000_000_000,
  getParsedTokenAccountsByOwner: async () => ({ value: [] }),
  getSignatureStatuses: async () => ({ value: [null] }),
};
const wallet = { publicKey: USER, sendTransaction: h.send, signTransaction: h.sign };
vi.mock('@solana/wallet-adapter-react', () => ({
  useConnection: () => ({ connection }),
  useWallet: () => wallet,
}));

import SolanaSwapPage from './SolanaSwapPage';

const say = (text: string) => {
  const box = screen.getByLabelText('Say the trade in words');
  fireEvent.change(box, { target: { value: text } });
  fireEvent.keyDown(box, { key: 'Enter' });
};
const said = () => screen.getByTestId('say-it-said').textContent ?? '';
const payBox = () => screen.getByLabelText(/^(Amount|US dollars) of \w+ to pay$/) as HTMLInputElement;
const buying = () => screen.getByTestId('buying').textContent;

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/solana');
  h.getQuote.mockReset();
  h.getQuote.mockImplementation(() => new Promise(() => {}));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('SolanaSwapPage: say it, it fills', () => {
  it('"buy 0.2 sol of bayla" fills the coins and the amount, and says what it filled', async () => {
    render(<SolanaSwapPage />);
    // Start from another pair, so the line has something to change.
    say('swap 5 usdc to sol');
    await waitFor(() => expect(payBox()).toHaveAccessibleName('Amount of USDC to pay'));
    expect(buying()).toBe('SOL');
    say('buy 0.2 sol of bayla');
    await waitFor(() => expect(payBox()).toHaveAccessibleName('Amount of SOL to pay'));
    expect(payBox().value).toBe('0.2');
    expect(buying()).toBe('BAYLA');
    expect(said()).toMatch(/^Filled: 0.2 SOL → BAYLA\. Your wallet still asks/);
    // The chart is handed the wallet, for its own trades as posts (owner's pick 31).
    expect(screen.getByTestId('buying')).toHaveAttribute('data-wallet', USER.toBase58());
  });

  it('dollars put the box in dollars', async () => {
    render(<SolanaSwapPage />);
    say('buy $20 of bayla');
    await waitFor(() => expect(payBox()).toHaveAccessibleName('US dollars of SOL to pay'));
    expect(payBox().value).toBe('20');
  });

  it('selling the coin the form was buying turns the other side to SOL, and "all" asks for MAX', async () => {
    render(<SolanaSwapPage />);
    expect(buying()).toBe('BAYLA');
    fireEvent.change(payBox(), { target: { value: '0.5' } });
    say('sell all bayla');
    await waitFor(() => expect(payBox()).toHaveAccessibleName('Amount of BAYLA to pay'));
    expect(buying()).toBe('SOL');
    // 0.5 was SOL: it is not left standing as 0.5 BAYLA.
    expect(payBox().value).toBe('');
    expect(said()).toMatch(/Press MAX for all of it/);
  });

  it('"all" after a line in dollars puts the box back in the coin, for MAX', async () => {
    render(<SolanaSwapPage />);
    say('swap $20 usdc for soy');
    await waitFor(() => expect(payBox()).toHaveAccessibleName('US dollars of USDC to pay'));
    say('sell all soy');
    await waitFor(() => expect(payBox()).toHaveAccessibleName('Amount of SOY to pay'));
    expect(payBox().value).toBe('');
  });

  it('knows every coin the page lists: the island’s coins and the staked SOLs too', async () => {
    render(<SolanaSwapPage />);
    say('sell 1000 soy');
    await waitFor(() => expect(payBox()).toHaveAccessibleName('Amount of SOY to pay'));
    say('buy 1 sol of jitosol');
    await waitFor(() => expect(buying()).toBe('JitoSOL'));
    expect(payBox()).toHaveAccessibleName('Amount of SOL to pay');
  });

  it('a line it does not understand changes nothing, and says why', async () => {
    render(<SolanaSwapPage />);
    fireEvent.change(payBox(), { target: { value: '0.5' } });
    say('buy 0.2 sol of wif');
    expect(said()).toMatch(/“wif” is not a coin listed here/);
    expect(payBox().value).toBe('0.5');
    expect(payBox()).toHaveAccessibleName('Amount of SOL to pay');
    expect(buying()).toBe('BAYLA');
  });

  it('it never sends: no wallet is asked, whatever is said', async () => {
    render(<SolanaSwapPage />);
    for (const line of ['buy 0.2 sol of bayla', 'sell all bayla', 'swap 1 usdc to sol', 'buy now']) say(line);
    await waitFor(() => expect(said()).not.toBe(''));
    expect(h.send).not.toHaveBeenCalled();
    expect(h.sign).not.toHaveBeenCalled();
  });
});
