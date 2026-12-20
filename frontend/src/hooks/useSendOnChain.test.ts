/**
 * useSendOnChain: a send pinned to one network asks a wallet elsewhere to switch first (2026-12-19).
 * These pin the edges an independent review found: no wallet, a wallet on a network the site does
 * not serve, and a press that no longer stands once the wallet answers.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { UserRejectedRequestError } from 'viem';

const w = vi.hoisted(() => ({
  connected: true,
  /** The wallet's network as its connection names it (useAccount().chainId). */
  walletChain: 1 as number | undefined,
  /** wagmi's remembered network (useChainId). */
  configChain: 1,
  switchChainAsync: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('wagmi', () => ({
  useAccount: () => ({ address: w.connected ? '0x1111111111111111111111111111111111111111' : undefined, isConnected: w.connected, chainId: w.connected ? w.walletChain : undefined }),
  useChainId: () => w.configChain,
  useSwitchChain: () => ({ switchChainAsync: w.switchChainAsync, isPending: false }),
}));
vi.mock('sonner', () => ({ toast: { error: w.toastError } }));

import { useSendOnChain } from './useSendOnChain';

const BASE = 8453;
/** A wallet whose answer to the switch the test gives when it likes. */
function heldSwitch() {
  let agree!: () => void;
  w.switchChainAsync.mockImplementation(
    ({ chainId }: { chainId: number }) =>
      new Promise((resolve) => {
        agree = () => {
          w.walletChain = chainId;
          resolve({ id: chainId });
        };
      }),
  );
  return () => agree();
}
const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

beforeEach(() => {
  w.connected = true;
  w.walletChain = 1;
  w.configChain = 1;
  w.switchChainAsync.mockReset();
  w.switchChainAsync.mockImplementation(async ({ chainId }: { chainId: number }) => ({ id: chainId }));
  w.toastError.mockReset();
});

describe('useSendOnChain', () => {
  it('with no wallet connected asks nothing: the send runs as before, and wagmi\'s own network is left alone', () => {
    w.connected = false;
    const write = vi.fn();
    const { result } = renderHook(() => useSendOnChain(BASE));
    expect(result.current.there).toBe(true);
    result.current.send(write);
    expect(write).toHaveBeenCalledTimes(1);
    expect(w.switchChainAsync).not.toHaveBeenCalled();
  });

  it('reads the wallet\'s network from its connection: a wallet on a network the site does not serve is not "already there"', async () => {
    // wagmi still remembers Base; the wallet is on BNB Chain.
    w.walletChain = 56;
    w.configChain = BASE;
    const write = vi.fn();
    const { result } = renderHook(() => useSendOnChain(BASE));
    expect(result.current.there).toBe(false);
    expect(result.current.walletChain).toBe(56);
    result.current.send(write);
    expect(w.switchChainAsync).toHaveBeenCalledWith({ chainId: BASE });
    await settle();
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('sends nothing when the page is gone by the time the wallet agrees', async () => {
    const agree = heldSwitch();
    const write = vi.fn();
    const { result, unmount } = renderHook(() => useSendOnChain(BASE));
    result.current.send(write);
    unmount();
    agree();
    await settle();
    expect(write).not.toHaveBeenCalled();
  });

  it('sends nothing when the page moved to another network while the wallet was asking', async () => {
    const agree = heldSwitch();
    const write = vi.fn();
    const { result, rerender } = renderHook(({ chain }) => useSendOnChain(chain), { initialProps: { chain: BASE } });
    result.current.send(write);
    rerender({ chain: 4663 });
    agree();
    await settle();
    expect(write).not.toHaveBeenCalled();
  });

  it('a refused switch is said where the caller asks, and not in a toast', async () => {
    w.switchChainAsync.mockImplementation(async () => {
      throw new UserRejectedRequestError(new Error('User rejected the request.'));
    });
    const say = vi.fn();
    const { result } = renderHook(() => useSendOnChain(BASE));
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.arrive({ say });
    });
    expect(ok).toBe(false);
    expect(say).toHaveBeenCalledWith('Your wallet stayed on Ethereum, so nothing was sent. This is on Base.');
    expect(w.toastError).not.toHaveBeenCalled();
  });
});
