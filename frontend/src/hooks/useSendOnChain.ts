import { useCallback } from 'react';
import { useChainId, useSwitchChain } from 'wagmi';
import { toast } from 'sonner';
import { isUserRejection, networkName } from '../lib/txErrors';

/**
 * A send pinned to one network (wagmi's `chainId` on a write) is refused while the wallet sits on
 * another: viem asks the wallet which network it is on and throws "The current chain of the wallet
 * (id: 1) does not match the target chain for the transaction (id: 8453 – Base)". The pools page and
 * the curve show the network picked in their drop-down or named in a link (`?c=`), which need not be
 * the wallet's, and a phone may never have switched (2026-12-19: a take-out on Base from a wallet
 * left on Ethereum stopped at that error, the switch banner far above the button).
 *
 * So each such send first asks the wallet to move to the send's network, as Uniswap's interface and
 * Harvest (useEvmHarvest) do. On it already: the send goes at once, as before. Asked and refused, or
 * the switch failed: it says so and nothing is sent.
 */
export function useSendOnChain(chainId: number) {
  const walletChainId = useChainId();
  const { switchChainAsync, isPending } = useSwitchChain();
  const there = walletChainId === chainId;

  /** True once the wallet is on the send's network; false (said in a toast) when it stayed where it was. */
  const arrive = useCallback(async (): Promise<boolean> => {
    if (there) return true;
    try {
      await switchChainAsync({ chainId });
      return true;
    } catch (e) {
      console.error('[useSendOnChain]', e);
      const to = networkName(chainId);
      toast.error(
        isUserRejection(e)
          ? `Your wallet stayed on ${networkName(walletChainId)}, so nothing was sent. This is on ${to}.`
          : `Your wallet could not switch to ${to}, so nothing was sent. Switch it to ${to} in the wallet, then try again.`,
      );
      return false;
    }
  }, [there, switchChainAsync, chainId, walletChainId]);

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

  return { send, arrive, there, switching: isPending };
}
