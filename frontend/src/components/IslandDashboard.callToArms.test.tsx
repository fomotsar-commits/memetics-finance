// The home's pool list with Call to Arms in it (owner, 2026-12-18: "yes change those its call to
// arms"). btrumpet's pool is a pool of the venue (VENUE_LADDERS), not an island room, so the list
// names it Call to Arms, sets it apart from the island's rooms, and never counts it as one of them.
// The pool exists only with the mainnet ladder program, so each test loads the module with it.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import type { WalletBoard } from '../hooks/useWalletBoard';

const board = vi.hoisted(() => ({ value: null as unknown as WalletBoard }));
vi.mock('../hooks/useWalletBoard', () => ({ useWalletBoard: () => board.value }));
vi.mock('@rainbow-me/rainbowkit', () => ({
  ConnectButton: { Custom: ({ children }: { children: (p: { openConnectModal: () => void; mounted: boolean }) => ReactNode }) => children({ openConnectModal: () => {}, mounted: true }) },
}));
vi.mock('./farm/HarvestCard', () => ({ HarvestCard: () => null }));

const MAINNET = 'EJLP5GEJXEyPTdoKbGtp2xJiREJpE4DkHSWbVEs9FfUQ';

async function home(program: string) {
  vi.resetModules();
  vi.stubEnv('VITE_BAYLA_LADDER_PROGRAM', program);
  const { IslandDashboard } = await import('./IslandDashboard');
  const { venuePoolRows } = await import('../lib/venuePools');
  render(
    <MemoryRouter initialEntries={['/']}>
      <IslandDashboard />
    </MemoryRouter>,
  );
  return venuePoolRows();
}

beforeEach(() => {
  board.value = { solanaAddress: null, evmAddress: null, holdings: [], positions: [], refresh: vi.fn() };
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe('IslandDashboard: Call to Arms in the pool list', () => {
  it('names it Call to Arms, with its ticker under the name, apart from the island and not counted as on it', async () => {
    const rows = await home(MAINNET);
    const island = rows.filter((r) => !r.venue);
    expect(rows.some((r) => r.id === 'call-to-arms'), 'precondition: the mainnet program lists the venue pool').toBe(true);

    // The island's list holds the island's rooms only.
    const onIsland = screen.getByRole('list', { name: 'Pools on the island' });
    expect(within(onIsland).getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual(island.map((r) => `/earn/${r.id}`));
    expect(within(onIsland).queryByRole('link', { name: /call to arms|btrumpet/i })).toBeNull();

    // Call to Arms is its own list, named by the pool, its ticker beside the name.
    const off = screen.getByRole('list', { name: 'Off the island' });
    const open = within(off).getByRole('link', { name: 'Open Call to Arms' });
    expect(open).toHaveAttribute('href', '/earn/call-to-arms');
    expect(open.querySelector('[data-ticker]')?.textContent).toBe('btrumpet');
    expect(screen.queryByRole('link', { name: 'Open btrumpet' })).toBeNull();

    // The summary counts the island's rooms as on the island, and names Call to Arms apart.
    const summary = onIsland.closest('details')!.querySelector('summary')!;
    expect(summary).toHaveTextContent(new RegExp(`^All ${island.length} pools on the island \\+ Call to Arms · \\d chains`));
  }, 30_000);

  it('lists nothing apart without the mainnet program: the island list and its count are as before', async () => {
    const rows = await home('');
    expect(rows.some((r) => r.venue)).toBe(false);
    expect(screen.queryByRole('list', { name: 'Off the island' })).toBeNull();
    expect(screen.queryByText('Off the island')).toBeNull();
    const summary = screen.getByRole('list', { name: 'Pools on the island' }).closest('details')!.querySelector('summary')!;
    expect(summary).toHaveTextContent(new RegExp(`^All ${rows.length} pools on the island · \\d chains`));
  }, 30_000);
});
