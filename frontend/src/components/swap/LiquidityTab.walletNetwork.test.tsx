/**
 * A WALLET ON ANOTHER NETWORK IS ASKED TO SWITCH BEFORE ANYTHING IS SENT (2026-12-19).
 *
 * The pools page shows the network picked in its drop-down or named in a pool link (`?c=8453`), which
 * need not be the wallet's. Every write names the page's network, and the wallet refused each one
 * while it sat elsewhere: on a phone, a take-out on Base from a wallet left on Ethereum stopped at
 * "The current chain of the wallet (id: 1) does not match the target chain for the transaction
 * (id: 8453 – Base)", the switch banner a screen above the button. Each send now asks the wallet to
 * switch first, as Uniswap's interface does; refused, nothing is sent and it says so.
 *
 * Driven through the real form and the real hooks; only wagmi is stubbed.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { UserRejectedRequestError } from 'viem';

type Hex = `0x${string}`;
type Sent = { address: Hex; functionName: string; args: readonly unknown[]; chainId: number; account?: Hex };

const ME = '0x1111111111111111111111111111111111111111';

const PAIR = '0x5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a';
const w = vi.hoisted(() => ({
  /** The network the wallet is on, as its connection names it (useAccount().chainId). */
  walletChain: 1,
  /** wagmi's remembered network (useChainId): it follows the wallet only onto networks this site serves. */
  configChain: undefined as number | undefined,
  /** The other coin in the wallet. */
  coinBalance: 0n,
  /** Whether the wallet has the switch request open (useSwitchChain's isPending). */
  switching: false,
  pairs: {} as Record<string, string>,
  weth: '',
  lp: 0n,
  allowance: 0n,
  writeContract: vi.fn(),
  switchChainAsync: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('wagmi', () => {
  const E18 = 10n ** 18n;
  const answer = (c: { address: string; functionName: string }) => {
    const onPair = c.address.toLowerCase() === '0x5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a';
    const is = (result: unknown) => ({ status: 'success' as const, result });
    switch (c.functionName) {
      // The ETH side is token0: 0.0147 ETH and 521,184 of the other coin, as the BRB pool on Base.
      case 'getReserves': return onPair ? is([14_683_698_429_389_880n, 521_184n * E18, 0]) : { status: 'failure' as const };
      case 'token0': return onPair ? is(w.weth) : { status: 'failure' as const };
      case 'totalSupply': return is(86_870_023_681_765_074_245n);
      case 'balanceOf': return is(onPair ? w.lp : w.coinBalance);
      case 'allowance': return is(w.allowance);
      case 'kLast': return is(1n);
      default: throw new Error(`unstubbed read: ${c.functionName}`);
    }
  };
  return {
    useAccount: () => ({ address: '0x1111111111111111111111111111111111111111', isConnected: true, chainId: w.walletChain }),
    useChainId: () => w.configChain ?? w.walletChain,
    useSwitchChain: () => ({ switchChainAsync: w.switchChainAsync, isPending: w.switching }),
    useWalletClient: () => ({ data: undefined }),
    useBalance: ({ query }: { query: { enabled: boolean } }) => ({ data: query.enabled ? { value: E18, decimals: 18 } : undefined, isError: false }),
    useReadContract: ({ address, functionName }: { address: string; functionName: string }) => ({
      data: functionName === 'POOL_OPENING_FEE' ? 6n * 10n ** 15n : functionName === 'getPair' ? (w.pairs[address.toLowerCase()] ?? '0x0000000000000000000000000000000000000000') : undefined,
      isError: false,
      refetch: vi.fn(),
    }),
    useReadContracts: ({ contracts, query }: { contracts: readonly { address: string; functionName: string }[]; query?: { enabled?: boolean } }) => ({
      data: query?.enabled === false ? undefined : contracts.map(answer),
      refetch: vi.fn(),
      isLoading: false,
    }),
    useWriteContract: () => ({ writeContract: w.writeContract, data: undefined, isPending: false, reset: vi.fn(), error: null }),
    useWaitForTransactionReceipt: () => ({ data: undefined, isLoading: false, isSuccess: false, isError: false }),
  };
});
vi.mock('@rainbow-me/rainbowkit', () => ({
  ConnectButton: { Custom: ({ children }: { children: (p: { openConnectModal: () => void; mounted: boolean }) => React.ReactNode }) => children({ openConnectModal: () => {}, mounted: true }) },
}));
vi.mock('../ArtImg', () => ({ ArtImg: () => null }));
vi.mock('./TokenSelectModal', () => ({ TokenSelectModal: () => null }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: w.toastError, info: vi.fn(), warning: vi.fn() } }));

import { LiquidityTab } from './LiquidityTab';
import { holdPress } from '../../test/holdPress';
import { liquidityVenueOn } from '../../lib/chains/liquidityVenue';

const BASE = 8453;
const base = liquidityVenueOn(BASE)!;
const form = () => <MemoryRouter><LiquidityTab chainId={BASE} /></MemoryRouter>;
let view: ReturnType<typeof render>;
const last = () => screen.getByTestId('liquidity-submit');
const sent = () => w.writeContract.mock.calls.map(([c]) => c as Sent);
/** Lets the wallet's answer to the switch, and what the form does next, settle. */
const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

/** Base's form, on the take-out, with all of the wallet's 86.5423 pool shares picked. */
function takeOutAll() {
  view = render(form());
  fireEvent.click(screen.getByRole('button', { name: 'Remove liquidity' }));
  fireEvent.click(screen.getByRole('button', { name: 'All' }));
}

beforeEach(() => {
  w.walletChain = 1;
  w.configChain = undefined;
  w.coinBalance = 0n;
  w.switching = false;
  w.pairs = { [base.factory.toLowerCase()]: PAIR };
  w.weth = base.weth;
  w.lp = 86_542_300_000_000_000_000n;
  w.allowance = 0n;
  w.writeContract.mockReset();
  w.toastError.mockReset();
  // A wallet that agrees: it is then on the network it was asked for.
  w.switchChainAsync.mockReset();
  w.switchChainAsync.mockImplementation(async ({ chainId }: { chainId: number }) => {
    w.walletChain = chainId;
    return { id: chainId };
  });
});

describe('a Base take-out from a wallet left on Ethereum', () => {
  it('says by the button that the wallet will be asked to switch to Base first', () => {
    takeOutAll();
    expect(last()).toHaveTextContent('Approve pool shares');
    expect(screen.getByTestId('liquidity-switch-first')).toHaveTextContent('Your wallet is on Ethereum. It will ask to switch to Base first.');
  });

  it('the approval asks the wallet to switch to Base, then sends it on Base: never to a wallet still on Ethereum', async () => {
    takeOutAll();
    fireEvent.click(last());
    expect(w.switchChainAsync).toHaveBeenCalledWith({ chainId: BASE });
    // Nothing goes out while the wallet is still being asked.
    expect(w.writeContract).not.toHaveBeenCalled();
    await settle();
    expect(sent()).toHaveLength(1);
    // From the wallet the form read: a wallet that changed accounts during the switch prompt is refused.
    expect(sent()[0]).toMatchObject({ address: PAIR, functionName: 'approve', chainId: BASE, account: ME });
    expect(sent()[0]!.args).toEqual([base.router, w.lp]);
    expect(w.switchChainAsync.mock.invocationCallOrder[0]!).toBeLessThan(w.writeContract.mock.invocationCallOrder[0]!);
  });

  it('the take-out itself, held, also switches first and then sends removeLiquidityETH on Base', async () => {
    w.allowance = 2n ** 255n;
    takeOutAll();
    expect(last()).toHaveTextContent('Hold to take it out');
    await holdPress(last());
    await settle();
    expect(w.switchChainAsync).toHaveBeenCalledWith({ chainId: BASE });
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ address: base.router, functionName: 'removeLiquidityETH', chainId: BASE, account: ME });
    expect(sent()[0]!.args[1]).toBe(w.lp);
    // The coins go back to the wallet the shares are taken from.
    expect(sent()[0]!.args[4]).toBe(ME);
  });

  it('a wallet that refuses the switch is sent nothing, and the form says so in words', async () => {
    w.switchChainAsync.mockImplementation(async () => {
      throw new UserRejectedRequestError(new Error('User rejected the request.'));
    });
    takeOutAll();
    fireEvent.click(last());
    await settle();
    expect(w.writeContract).not.toHaveBeenCalled();
    expect(w.toastError).toHaveBeenCalledWith('Your wallet stayed on Ethereum, so nothing was sent. This is on Base.');
  });

  it('a switch that fails for another reason is sent nothing either, and says what to do', async () => {
    w.switchChainAsync.mockImplementation(async () => {
      throw new Error('Unrecognized chain ID "0x2105".');
    });
    takeOutAll();
    fireEvent.click(last());
    await settle();
    expect(w.writeContract).not.toHaveBeenCalled();
    expect(w.toastError).toHaveBeenCalledWith('Your wallet could not switch to Base, so nothing was sent. Switch it to Base in the wallet, then try again.');
  });

  it('putting coins in also switches first, then sends addLiquidityETH on Base', async () => {
    w.allowance = 2n ** 255n;
    w.coinBalance = 10n ** 30n;
    view = render(form());
    fireEvent.change(screen.getByRole('textbox', { name: 'ETH to put in' }), { target: { value: '0.001' } });
    expect(last()).toHaveTextContent(/^Hold to/);
    expect(screen.getByTestId('liquidity-switch-first')).toHaveTextContent('Your wallet is on Ethereum. It will ask to switch to Base first.');
    await holdPress(last());
    await settle();
    expect(w.switchChainAsync).toHaveBeenCalledWith({ chainId: BASE });
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ address: base.router, functionName: 'addLiquidityETH', chainId: BASE, account: ME });
    expect(w.switchChainAsync.mock.invocationCallOrder[0]!).toBeLessThan(w.writeContract.mock.invocationCallOrder[0]!);
  });

  it('while the wallet has the switch open, the button says so and cannot be pressed again', () => {
    takeOutAll();
    w.switching = true;
    view.rerender(form());
    expect(last()).toHaveTextContent('Switch to Base in your wallet…');
    expect(last()).toBeDisabled();
  });
});

describe('a wallet on a network this site does not serve', () => {
  it('is named as the wallet names it, and asked to switch: wagmi\'s remembered Base is not where the wallet is', async () => {
    // BNB Chain: wagmi keeps its last served network, Base, while the wallet sits on 56.
    w.walletChain = 56;
    w.configChain = BASE;
    takeOutAll();
    expect(screen.getByTestId('liquidity-switch-first')).toHaveTextContent('Your wallet is on BNB Chain. It will ask to switch to Base first.');
    fireEvent.click(last());
    expect(w.writeContract).not.toHaveBeenCalled();
    await settle();
    expect(w.switchChainAsync).toHaveBeenCalledWith({ chainId: BASE });
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ functionName: 'approve', chainId: BASE });
  });
});

describe('a wallet already on the page\'s network', () => {
  it('sends at once, with no switch asked and no line about one', () => {
    w.walletChain = BASE;
    takeOutAll();
    expect(screen.queryByTestId('liquidity-switch-first')).toBeNull();
    fireEvent.click(last());
    // At once: no wait for any answer.
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ functionName: 'approve', chainId: BASE });
    expect(w.switchChainAsync).not.toHaveBeenCalled();
    view.unmount();
  });
});
