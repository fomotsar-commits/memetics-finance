/**
 * The curve's sends ask a wallet on another network to switch before anything is sent (2026-12-19).
 *
 * Each names the curve's chain, and a wallet left elsewhere refused it with viem's "The current chain
 * of the wallet (id: 1) does not match the target chain for the transaction (id: 8453 – Base)",
 * shown raw. The same class as the pools form's take-out (components/swap/
 * LiquidityTab.walletNetwork.test.tsx): each send now asks the wallet to switch first; refused,
 * nothing is sent and it is said in words.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { UserRejectedRequestError, parseEther } from 'viem';
import { toast } from 'sonner';

const USER = '0x1111111111111111111111111111111111111111' as const;
const LAUNCHER = '0x3333333333333333333333333333333333333333' as const;
const TOKEN = '0x4444444444444444444444444444444444444444' as const;
const BASE = 8453;

const w = vi.hoisted(() => ({
  walletChain: 1,
  reads: {} as Record<string, unknown>,
  writeContract: vi.fn(),
  switchChainAsync: vi.fn(),
}));

vi.mock('wagmi', () => ({
  useAccount: () => ({ address: USER }),
  useChainId: () => w.walletChain,
  useSwitchChain: () => ({ switchChainAsync: w.switchChainAsync, isPending: false }),
  useWriteContract: () => ({ writeContract: w.writeContract, isPending: false }),
  useReadContract: ({ functionName }: { functionName: string }) => ({ data: w.reads[functionName], isError: false, refetch: vi.fn() }),
  useWaitForTransactionReceipt: () => ({ isSuccess: false, isError: false, error: null, data: undefined }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock('../../hooks/useCurveIdentity', () => ({ useCurveIdentity: () => ({ status: 'resolving' }) }));
vi.mock('framer-motion', () => {
  const Div = ({ children, ...props }: { children?: React.ReactNode }) => <div {...props}>{children}</div>;
  const passthrough = new Proxy({}, { get: () => Div });
  return { m: passthrough, motion: passthrough, AnimatePresence: ({ children }: { children?: React.ReactNode }) => <>{children}</> };
});

import { CurveTradePanel } from './CurveTradePanel';
import { CurveCreatorClaim } from '../../pages/CurveTokenPage';

/** At its raise target and not yet graduated: Finalize graduation is a single press with no amount. */
const DEFERRED_LAUNCH = {
  creator: USER,
  virtualEth: parseEther('0.2'),
  graduationEth: parseEther('3.8'),
  feeBps: 100,
  creatorFeeShareBps: 4000,
  treasuryFeeShareBps: 2500,
  reserveRecipient: USER,
  saleSupply: 10n ** 27n,
  reserveAmount: 0n,
  ethReserve: parseEther('3.8'),
  tokenReserve: 10n ** 26n,
  graduated: false,
};

const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const sentChains = () => w.writeContract.mock.calls.map(([c]) => (c as { chainId: number }).chainId);

beforeEach(() => {
  w.walletChain = 1;
  w.reads = { getLaunch: DEFERRED_LAUNCH, creatorFeeOf: parseEther('0.5') };
  w.writeContract.mockReset();
  w.switchChainAsync.mockReset();
  w.switchChainAsync.mockImplementation(async ({ chainId }: { chainId: number }) => {
    w.walletChain = chainId;
    return { id: chainId };
  });
  vi.mocked(toast.error).mockClear();
});

describe('a Base curve from a wallet left on Ethereum', () => {
  const finalize = () => screen.getByRole('button', { name: /finalize graduation/i });
  const panel = () => render(<MemoryRouter><CurveTradePanel launcher={LAUNCHER} token={TOKEN} chainId={BASE} /></MemoryRouter>);
  const claim = () => render(<CurveCreatorClaim launcher={LAUNCHER} chainId={BASE} token={TOKEN} creator={USER} />);

  it('Finalize asks the wallet to switch to Base, then sends on Base', async () => {
    panel();
    fireEvent.click(finalize());
    expect(w.switchChainAsync).toHaveBeenCalledWith({ chainId: BASE });
    expect(w.writeContract).not.toHaveBeenCalled();
    await settle();
    expect(sentChains()).toEqual([BASE]);
    expect(w.switchChainAsync.mock.invocationCallOrder[0]!).toBeLessThan(w.writeContract.mock.invocationCallOrder[0]!);
  });

  it('the creator\'s Claim also switches first, then sends on Base', async () => {
    claim();
    fireEvent.click(screen.getByRole('button', { name: /^claim$/i }));
    expect(w.switchChainAsync).toHaveBeenCalledWith({ chainId: BASE });
    await settle();
    expect(sentChains()).toEqual([BASE]);
  });

  it('a wallet that refuses the switch is sent nothing, and it is said in words', async () => {
    w.switchChainAsync.mockImplementation(async () => {
      throw new UserRejectedRequestError(new Error('User rejected the request.'));
    });
    panel();
    fireEvent.click(finalize());
    await settle();
    expect(w.writeContract).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Your wallet stayed on Ethereum, so nothing was sent. This is on Base.');
  });

  it('a wallet already on Base is sent to at once, with no switch asked', () => {
    w.walletChain = BASE;
    panel();
    fireEvent.click(finalize());
    expect(sentChains()).toEqual([BASE]);
    expect(w.switchChainAsync).not.toHaveBeenCalled();
  });
});
