/**
 * CALL TO ARMS IN THE CITY (owner, 2026-12-19: "add the call to arms to the city", then, the island
 * being full, "The empty lot"). The venue's own staking pools stand on the island's one empty lot as
 * a chicken pen each (owner, 2026-12-17: "i just dont want to confuse bungalows with call to arms"):
 * the card names each pool's coin with its whole address and its page on Earn, and a wallet's pay in
 * one of them walks to its door like a bungalow's.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// The pools are listed only when the build points at the mainnet ladder program, as production's does.
vi.hoisted(() => {
  vi.stubEnv('VITE_BAYLA_LADDER_PROGRAM', 'EJLP5GEJXEyPTdoKbGtp2xJiREJpE4DkHSWbVEs9FfUQ');
});

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { VENUE_LADDERS } from '../lib/bungalows';
import type { PoolRead } from '../lib/city/plan';
import type { CityReads } from '../hooks/useCityReads';
import { PIECE_MEDIUM, closeUpSrc } from '../lib/city/render';

const reads = vi.hoisted(() => ({ current: null as CityReads | null }));
vi.mock('../hooks/useCityReads', async (actual) => ({
  ...(await actual<typeof import('../hooks/useCityReads')>()),
  useCityReads: () => reads.current!,
}));
const drawing = vi.hoisted(() => ({ press: (_id: string): void => {} }));
vi.mock('../components/city/CityCanvas', () => ({
  CityCanvas: ({ onSelect }: { onSelect: (id: string) => void }) => {
    drawing.press = onSelect;
    return <canvas aria-hidden="true" data-testid="city-canvas" />;
  },
}));

import CityPage from './CityPage';
import { cityPens, cityRooms } from '../hooks/useCityReads';

const rooms = cityRooms();
const pens = cityPens();
const btrumpet = VENUE_LADDERS.find((v) => v.id === 'call-to-arms')!;
const bigBrain = VENUE_LADDERS.find((v) => v.id === 'big-brain')!;
const base = (over: Partial<CityReads> = {}): CityReads => ({ rooms, pens, pools: new Map<string, PoolRead>(), poolsReadAt: null, wallet: 'none', chains: [], pay: { rooms: [], unread: 0 }, ...over });
const mount = (r: CityReads) => {
  reads.current = r;
  return render(<MemoryRouter><CityPage /></MemoryRouter>);
};
const card = () => within(screen.getByTestId('city-card'));
const wallet = () => within(screen.getByTestId('city-wallet'));
const list = () => within(screen.getByRole('navigation', { name: 'Every plot' }));

beforeEach(() => {
  reads.current = null;
  Element.prototype.scrollIntoView = vi.fn();
});

describe('/city: Call to Arms', () => {
  it('lists Call to Arms among the plots, the island’s twenty still', () => {
    mount(base());
    const names = list().getAllByRole('button').map((b) => b.textContent);
    expect(names).toHaveLength(20);
    expect(names).toContain('CALL TO ARMS');
  });

  it('shows its pens’ close-up, says it is no bungalow, and names each pool’s coin with its whole address and its page on Earn', () => {
    mount(base());
    fireEvent.click(list().getByRole('button', { name: 'CALL TO ARMS' }));
    expect(card().getByRole('heading').textContent).toBe('Call to Arms');
    expect(card().getByRole('img').getAttribute('src')).toBe(closeUpSrc('arms'));
    expect(card().getByRole('img').getAttribute('alt')).toBe('Call to Arms, The Chicken Pens, close up');
    expect(card().getByText(PIECE_MEDIUM.pens!)).toBeTruthy();
    expect(card().getByText(/^Not a bungalow/)).toBeTruthy();
    // no market pool line: a pen is no bungalow, and has none
    expect(card().queryByText(/Pool not read|market pool/)).toBeNull();
    for (const v of [btrumpet, bigBrain]) {
      expect(card().getByText(v.symbol)).toBeTruthy();
      expect(card().getByText(v.address)).toBeTruthy();
      expect(card().getByRole('link', { name: `Open ${v.symbol}` }).getAttribute('href')).toBe(`/earn/${v.id}`);
    }
    expect(card().getAllByRole('link').map((a) => a.textContent)).toEqual(['Open btrumpet', 'Open BIG BRAIN']);
  });

  it('opens, from inside, a door to each pen’s page on Earn', () => {
    mount(base());
    act(() => drawing.press('arms'));
    const inside = within(screen.getByRole('region', { name: 'Inside Call to Arms' }));
    expect(inside.getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Open btrumpet', '/earn/call-to-arms'],
      ['Open BIG BRAIN', '/earn/big-brain'],
    ]);
  });

  it('opens nothing for a pen the build does not list, though it still names the plot', () => {
    mount(base({ pens: [] }));
    fireEvent.click(list().getByRole('button', { name: 'CALL TO ARMS' }));
    expect(card().getByRole('heading').textContent).toBe('Call to Arms');
    expect(card().queryByRole('link')).toBeNull();
  });

  // Before 2026-12-19 the city had no plot for these pools, so a wallet paid only by one read
  // "No staking pay is waiting", while Earn showed its pay.
  it('names a Call to Arms pool holding pay for the wallet, never says none is waiting, and shows its pens on a press', () => {
    mount(base({ wallet: 'read', chains: ['Solana'], pay: { rooms: ['big-brain'], unread: 0 } }));
    expect(wallet().queryByText(/No staking pay/)).toBeNull();
    const pools = within(wallet().getByRole('list', { name: 'Pools holding pay for you' }));
    expect(pools.getAllByRole('button').map((b) => b.textContent)).toEqual(['BIG BRAIN']);
    fireEvent.click(pools.getByRole('button', { name: 'BIG BRAIN' }));
    expect(card().getByRole('heading').textContent).toBe('Call to Arms');
    expect(wallet().getByRole('link', { name: 'Claim on Earn' }).getAttribute('href')).toBe('/earn');
  });

  it('lists both pools and a bungalow’s when all three pay, each once', () => {
    mount(base({ wallet: 'read', chains: ['Solana'], pay: { rooms: ['bayla', 'call-to-arms', 'big-brain'], unread: 0 } }));
    const pools = within(wallet().getByRole('list', { name: 'Pools holding pay for you' }));
    expect(pools.getAllByRole('button').map((b) => b.textContent)).toEqual(['BAYLA', 'btrumpet', 'BIG BRAIN']);
  });
});
