import { useSyncExternalStore } from 'react';
import type { PoolView } from './poolFinder';

/**
 * What All pools last read, for the drawings elsewhere on the page: each pool as it is now (the jar on
 * a position, ShareTank.tsx) and Jupiter's dollars (how deep a pool is, PoolDeep.tsx). That list reads
 * again every 30 seconds while the tab is in view (usePoolList.ts), so nothing here costs a call. In
 * memory, for the page. Null where no list is drawn.
 */
export interface LiveList {
  /** `unread`: the list or its prices failed, which is not "nothing". */
  state: 'reading' | 'read' | 'unread';
  views: ReadonlyMap<string, PoolView>;
  usd: ReadonlyMap<string, number> | null;
}

let list: LiveList | null = null;
const listeners = new Set<() => void>();

export function publishLiveList(next: LiveList | null): void {
  list = next;
  listeners.forEach((l) => l());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useLiveList(): LiveList | null {
  return useSyncExternalStore(subscribe, () => list, () => null);
}

export function useLivePool(address: string): PoolView | null {
  return useSyncExternalStore(subscribe, () => list?.views.get(address) ?? null, () => null);
}
