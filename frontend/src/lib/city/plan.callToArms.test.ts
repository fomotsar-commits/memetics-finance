import { describe, it, expect, vi } from 'vitest';

// The Call to Arms pools are listed only when the build points at the mainnet ladder program, as
// production's does (lib/bungalows.ts VENUE_LADDERS): this file looks at production's island.
vi.hoisted(() => {
  vi.stubEnv('VITE_BAYLA_LADDER_PROGRAM', 'EJLP5GEJXEyPTdoKbGtp2xJiREJpE4DkHSWbVEs9FfUQ');
});

import { BUNGALOWS, VENUE_LADDERS } from '../bungalows';
import type { Pt } from '../iso';
import { cityPens, cityRooms } from '../../hooks/useCityReads';
import { KERB, PEN_BOXES, ZEBRA_SHARE, buildPlan, crossing, onSite, plotCorners, roadDistance } from './plan';

const rooms = cityRooms();
const pens = cityPens();
const plan = buildPlan(rooms, pens);
const arms = plan.byId.get('arms')!;

const inPoly = (poly: readonly Pt[], [x, y]: Pt): boolean => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!;
    const [xj, yj] = poly[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};

// Owner, 2026-12-19: "add the call to arms to the city"; the island being full, "The empty lot".
describe('Call to Arms in the city', () => {
  it('stands on the island’s empty lot, a chicken pen for each of its pools, left to right as the registry lists them', () => {
    expect(VENUE_LADDERS.map((v) => v.id)).toEqual(['call-to-arms', 'big-brain']);
    expect(arms.kind).toBe('civic');
    expect(arms.piece).toBe('pens');
    expect(arms.name).toBe('Call to Arms');
    // the empty lot it took: the same frame, the same ground
    expect([arms.c, arms.r]).toEqual([4, 0]);
    expect(plan.byId.has('lot')).toBe(false);
    expect(arms.pens!.map((p) => p.id)).toEqual(['call-to-arms', 'big-brain']);
    expect(arms.pens!.map((p) => p.slot)).toEqual([0, 1]);
  });

  it('is no bungalow: no building, no market pool, no mural, and no row of the island’s registry', () => {
    expect(arms.pool).toBeUndefined();
    expect(arms.mural).toBeUndefined();
    expect(arms.walk).toBeUndefined();
    for (const pen of arms.pens!) {
      expect(BUNGALOWS.some((b) => b.id === pen.id), pen.id).toBe(false);
      expect(plan.byId.has(pen.id), pen.id).toBe(false);
    }
    expect(plan.unplaced).toEqual([]);
  });

  it('gives each pen the registry’s own facts: its ticker, its coin’s whole address, its page on Earn', () => {
    for (const pen of arms.pens!) {
      const v = VENUE_LADDERS.find((x) => x.id === pen.id)!;
      expect(pen.tick).toBe(v.symbol);
      expect(pen.addr).toBe(v.address);
      expect(pen.chain).toBe('solana');
      expect(pen.acc).toBe(v.accent);
      expect(pen.href).toBe(`/earn/${v.id}`);
    }
  });

  // Owner, 2026-12-19: BIG BRAIN's picture is a link to DEX Screener, not a file of the site's: "Plain grass for BIG BRAIN".
  it('lays a coin’s picture on its pen’s grass only from a file the site keeps', () => {
    expect(arms.pens!.map((p) => p.art)).toEqual(['/tokens/coins/btrumpet.webp', undefined]);
  });

  it('keeps each pen inside the plot and clear of the other, its gate on its front fence', () => {
    for (const b of PEN_BOXES) {
      expect(b.x0).toBeGreaterThan(0);
      expect(b.x1).toBeLessThan(7);
      expect(b.y0).toBeGreaterThan(0);
      expect(b.y1).toBeLessThan(6);
      expect(b.gate).toBeGreaterThan(b.x0);
      expect(b.gate).toBeLessThan(b.x1);
    }
    expect(PEN_BOXES[0]!.x1).toBeLessThan(PEN_BOXES[1]!.x0);
  });
});

describe('the walk to the wallet from a pen', () => {
  const door = plan.wallet.walk!.at(-1)!;
  const tail = plan.wallet.walk!.length;

  it('leaves each pen by its own gate, and comes in at the wallet door', () => {
    for (const pen of arms.pens!) {
      const walk = pen.walk!;
      const box = PEN_BOXES[pen.slot]!;
      expect(walk[0]).toEqual(onSite(arms, arms.x0 + box.gate, arms.y0 + box.y1));
      expect(inPoly(plotCorners(arms), [walk[0]![0], walk[0]![1]]), pen.id).toBe(true);
      expect(walk.at(-1)).toEqual(door);
      // its people carry its coin's colour, under its own ticker, by Harvest's own id for its pay
      expect(plan.ways.get(pen.id)).toMatchObject({ id: pen.id, plot: arms, tick: pen.tick, colour: pen.acc, walk });
    }
    expect(arms.pens![0]!.walk).not.toEqual(arms.pens![1]!.walk);
  });

  it('keeps to the pavements, and walks through nobody else’s plot', () => {
    const others = plan.plots.filter((o) => o !== arms && o !== plan.wallet).map((o) => plotCorners(o));
    for (const pen of arms.pens!) {
      const walk = pen.walk!;
      const street = walk.slice(pen.garden.length, walk.length - tail);
      expect(street.length, pen.id).toBeGreaterThan(2);
      for (const q of street) {
        const d = roadDistance(plan.roads, [q[0], q[1]]);
        expect(d, `${pen.id} off the pavement at ${q}`).toBeGreaterThan(KERB - 0.05);
        expect(d, `${pen.id} off the pavement at ${q}`).toBeLessThan(2 * KERB + 0.05);
      }
      for (let i = 0; i < walk.length - 1; i++) {
        const [a, b] = [walk[i]!, walk[i + 1]!];
        const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.2);
        for (let k = 0; k <= n; k++) {
          const q: Pt = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
          expect(others.some((o) => inPoly(o, q)), `${pen.id} walks through a plot at ${q}`).toBe(false);
        }
      }
    }
  });

  it('paints a crossing wherever any walk, a room’s or a pen’s, goes over a road, and nowhere else', () => {
    const over: { road: string; at: Pt }[] = [];
    for (const { walk } of plan.ways.values())
      for (let i = 0; i < walk.length - 1; i++)
        for (const r of plan.roads)
          for (let j = 0; j < r.pts.length - 1; j++) {
            const x = crossing([walk[i]![0], walk[i]![1]], [walk[i + 1]![0], walk[i + 1]![1]], r.pts[j]!, r.pts[j + 1]!);
            if (x) over.push({ road: r.id, at: x.at });
          }
    for (const o of over)
      expect(plan.zebras.some((z) => z.road === o.road && Math.hypot(z.x - o.at[0], z.y - o.at[1]) < ZEBRA_SHARE), `no zebra at ${o.road} ${o.at}`).toBe(true);
    for (const z of plan.zebras)
      expect(over.some((o) => o.road === z.road && Math.hypot(z.x - o.at[0], z.y - o.at[1]) < 1e-9), `a zebra nobody crosses on ${z.road}`).toBe(true);
  });

  it('walks nobody from a pen the registry does not list, though its pen is still drawn', () => {
    const none = buildPlan(rooms, []);
    expect(none.byId.get('arms')!.piece).toBe('pens');
    expect(none.byId.get('arms')!.pens).toEqual([]);
    expect([...none.ways.keys()].filter((id) => id === 'call-to-arms' || id === 'big-brain')).toEqual([]);
    // one listed: only its own way, from its own gate
    const one = buildPlan(rooms, pens.filter((p) => p.id === 'big-brain'));
    expect(one.byId.get('arms')!.pens!.map((p) => [p.id, p.slot])).toEqual([['big-brain', 1]]);
    expect(one.ways.has('call-to-arms')).toBe(false);
    expect(one.ways.get('big-brain')!.walk).toEqual(plan.ways.get('big-brain')!.walk);
  });

  it('moves no room’s walk or crossing: the pens only add their own', () => {
    const before = buildPlan(rooms, []);
    for (const [id, w] of before.ways) expect(plan.ways.get(id)!.walk, id).toEqual(w.walk);
    expect(plan.zebras).toEqual(before.zebras);
  });
});
