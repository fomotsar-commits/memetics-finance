import { useCallback, useEffect, useRef } from 'react';
import { useAccount, useChainId, useSwitchChain } from 'wagmi';
import { toast } from 'sonner';
import { isUserRejection, networkName } from '../lib/txErrors';

/**
 * A send pinned to one network (wagmi's `chainId` on a write) is refused while the wallet sits on
 * another: viem asks the wallet which network it is on and throws "The current chain of the wallet
 * (id: 1) does not match the target chain for the transaction (id: 8453 – Base)". The pools page, the
 * curve and the island basket show the network picked in their drop-down or named in a link (`?c=`),
 * which need not be the wallet's, and a phone may never have switched (2026-12-19: a take-out on Base
 * from a wallet left on Ethereum stopped at that error, the switch banner far above the button).
 *
 * So each such send first asks the wallet to move to the send's network, as Uniswap's interface and
 * Harvest (useEvmHarvest) do. On it already: the send goes at once, as before. Asked and refused, or
 * the switch failed: it says so and nothing is sent.
 *
 * - No wallet: nothing is asked and the send runs as before (it says "connect"). wagmi's switch with
 *   no wallet only moves its own remembered network, which would quietly turn the whole site.
 * - The wallet's network is the connection's own (`useAccount().chainId`): `useChainId()` never names
 *   a network this app does not serve, so a wallet on one would read as already there.
 * - Gone from the page, or moved to another network while the wallet asked: what was pressed no
 *   longer stands, so nothing is sent.
 */
export function useSendOnChain(chainId: number) {
  const { address, isConnected, chainId: connectionChainId } = useAccount();
  const configChainId = useChainId();
  const { switchChainAsync, isPending } = useSwitchChain();
  const linked = isConnected || !!address;
  const walletChain = (linked ? connectionChainId : undefined) ?? configChainId;
  const there = !linked || walletChain === chainId;

  const alive = useRef(true);
  const target = useRef(chainId);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    target.current = chainId;
  }, [chainId]);

  /**
   * True once the wallet is on the send's network; false when it stayed where it was (said in a
   * toast, or through `say`) or the press no longer stands.
   */
  const arrive = useCallback(
    async (opts?: { say?: (text: string) => void }): Promise<boolean> => {
      if (there) return true;
      try {
        await switchChainAsync({ chainId });
      } catch (e) {
        console.error('[useSendOnChain]', e);
        const to = networkName(chainId);
        const text = isUserRejection(e)
          ? `Your wallet stayed on ${networkName(walletChain)}, so nothing was sent. This is on ${to}.`
          : `Your wallet could not switch to ${to}, so nothing was sent. Switch it to ${to} in the wallet, then try again.`;
        if (opts?.say) opts.say(text);
        else toast.error(text);
        return false;
      }
      return alive.current && target.current === chainId;
    },
    [there, switchChainAsync, chainId, walletChain],
  );

  /** Runs `write` now when the wallet is already there (no wait, as before); else once it has switched. */
  const send = useCallback(
    (write: () => void) => {
      if (there) {
        write();
        return;
      }
      void arrive().then((ok) => {
        if (ok) write();
      });
    },
    [there, arrive],
  );

  return { send, arrive, there, walletChain, switching: isPending };
}
