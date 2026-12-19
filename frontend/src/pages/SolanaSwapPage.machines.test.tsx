import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, configure, within } from '@testing-library/react';
import { PublicKey } from '@solana/web3.js';
import type { ReactNode } from 'react';

/**
 * A MACHINE FOR EACH ORDER (owner's pick 18, 2026-12-16), wired into the swap page's tabs: the
 * limit order's float stands over the market read from the page's own two USD prices, the DCA's
 * drops are the form's buys and an open order's are Jupiter's own figures, and the VWAP wheel
 * has a paddle for every slice picked.
 */

vi.setConfig({ testTimeout: 30_000 });
configure({ asyncUtilTimeout: 10_000 });

const USER = new PublicKey('5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9');
const SOL_MINT = 'So11111111111111111111111111111111111111112';
const BAYLA_MINT = '7hmVkPXmVagxoptAEpx4jBzZVHwGLdFj6c1y42qxpump';

const h = vi.hoisted(() => ({ prices: {} as Record<string, number>, trigger: [] as unknown[], recurring: [] as unknown[] }));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock('../lib/analytics', () => ({ trackPageView: vi.fn() }));
vi.mock('../hooks/usePageTitle', () => ({ usePageTitle: vi.fn() }));
vi.mock('../components/ArtImg', () => ({ ArtImg: () => null }));
vi.mock('../components/ClockLine', () => ({ ClockLine: () => null }));
vi.mock('../components/swap/ChainSwitch', () => ({ ChainSwitch: () => null }));
vi.mock('../components/swap/SolanaRouteLine', () => ({ SolanaRouteLine: () => null }));
vi.mock('../components/solana/PairChart', () => ({ PairChart: () => null }));
vi.mock('../components/solana/TokenDetail', () => ({ TokenDetail: () => null }));
vi.mock('../components/solana/SolanaConnectButton', () => ({ SolanaConnectButton: () => null }));
vi.mock('../components/solana/SolanaProviders', () => ({ SolanaProviders: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock('../lib/solanaTokenList', async (orig) => ({
  ...(await orig<typeof import('../lib/solanaTokenList')>()),
  fetchTrending: vi.fn(async () => []),
}));
vi.mock('../lib/jupiter', async (orig) => ({
  ...(await orig<typeof import('../lib/jupiter')>()),
  getQuote: vi.fn(() => new Promise(() => {})),
  getUsdPrices: vi.fn(async () => h.prices),
  getShield: vi.fn(async () => ({})),
  getTriggerOrders: vi.fn(async () => h.trigger),
  getRecurringOrders: vi.fn(async () => h.recurring),
}));
const connection = {
  getBalance: async () => 5_000_000_000,
  getParsedTokenAccountsByOwner: async () => ({ value: [] }),
  getMultipleAccountsInfo: async () => [],
  getSignatureStatuses: async () => ({ value: [null] }),
};
const wallet = { publicKey: USER, sendTransaction: vi.fn(), signTransaction: vi.fn() };
vi.mock('@solana/wallet-adapter-react', () => ({
  useConnection: () => ({ connection }),
  useWallet: () => wallet,
}));

import SolanaSwapPage from './SolanaSwapPage';

const tab = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/solana');
  h.prices = { [SOL_MINT]: 200, [BAYLA_MINT]: 0.001 };
  h.trigger = [];
  h.recurring = [];
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('SolanaSwapPage: a machine for each order', () => {
  it('limit: your price floats over the market, read from the page’s own two prices', async () => {
    h.trigger = [
      { orderKey: 'K1', inputMint: SOL_MINT, outputMint: BAYLA_MINT, makingAmount: '1000000000', takingAmount: '300000000000' },
      // Another pair's order is not a float on this pair's water.
      { orderKey: 'K2', inputMint: BAYLA_MINT, outputMint: SOL_MINT, makingAmount: '300000000000', takingAmount: '1000000000' },
    ];
    render(<SolanaSwapPage />);
    // Let the page read its prices on the swap tab first.
    await waitFor(() => expect(screen.getByLabelText(/Amount of SOL to pay/)).toBeInTheDocument());
    tab('Limit order');
    fireEvent.change(screen.getByLabelText('Target price in BAYLA'), { target: { value: '250000' } });
    // 1 SOL = $200 and 1 BAYLA = $0.001: the market is 200,000 BAYLA a SOL.
    await waitFor(() => expect(screen.getByTestId('limit-float')).toHaveTextContent('Fills if 1 SOL reaches 250,000 BAYLA: 25.0% above now.'));
    // The open order on this pair floats beside it.
    await waitFor(() => expect(screen.getByTestId('limit-float')).toHaveTextContent('Grey: your open order.'));
  });

  it('limit: with a price not read, the market is said to be not read', async () => {
    h.prices = { [SOL_MINT]: 200 };
    render(<SolanaSwapPage />);
    tab('Limit order');
    fireEvent.change(screen.getByLabelText('Target price in BAYLA'), { target: { value: '250000' } });
    expect(within(screen.getByTestId('limit-float')).getByText('market price not read')).toBeInTheDocument();
  });

  it('DCA: the form’s buys as drops, and an open order’s buys from Jupiter’s figures', async () => {
    h.recurring = [{ orderKey: 'R1', inputMint: SOL_MINT, outputMint: BAYLA_MINT, inDeposited: '400000000', inUsed: '100000000', inWithdrawn: '0', inAmountPerCycle: '100000000', cycleFrequency: '86400' }];
    render(<SolanaSwapPage />);
    tab('DCA');
    fireEvent.change(screen.getByLabelText('Total SOL to invest'), { target: { value: '1' } });
    const drips = await screen.findAllByTestId('dca-drip');
    expect(drips[0]).toHaveTextContent('4 drops of 0.25 SOL');
    await waitFor(() => expect(screen.getByRole('img', { name: '1 of 4 buys done, 3 left.' })).toBeInTheDocument());
  });

  it('VWAP: a paddle for every slice picked', async () => {
    render(<SolanaSwapPage />);
    tab('VWAP');
    const picked = Number((screen.getByLabelText('Number of slices') as HTMLSelectElement).value);
    expect(screen.getByTestId('vwap-wheel').querySelectorAll('.wheel-paddle')).toHaveLength(picked);
  });
});
