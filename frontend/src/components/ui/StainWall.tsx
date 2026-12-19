import { stains, type PriceStays } from '../../lib/solana/lp/priceStains';

const BINS = 72;

/**
 * A wall the price has marked (owner's pick 21, 2026-12-16): along it run the prices `from` to `to`, and
 * the deeper a stain, the longer the price stood there. Decoration to a reader: the words beside it say
 * since when. `turned`: the highest price on the left, for prices said the other way round.
 */
export function StainWall({ stays, from, to, turned = false }: { stays: PriceStays; from: number; to: number; turned?: boolean }) {
  const marks = stains(stays, from, to, BINS);
  if (turned) marks.reverse();
  // Damp spreads: a mark wets its neighbours a little, so a price that barely moved is still seen.
  const damp = marks.map((m, i) => Math.max(m, 0.45 * Math.max(marks[i - 1] ?? 0, marks[i + 1] ?? 0)));
  const stops = damp.map((m, i) => `rgba(43,22,8,${(m > 0 ? 0.14 + 0.78 * Math.sqrt(m) : 0).toFixed(2)}) ${(((i + 0.5) / BINS) * 100).toFixed(2)}%`);
  return <i className="stain" aria-hidden="true" data-testid="price-stains" style={{ backgroundImage: `linear-gradient(90deg, ${stops.join(',')})` }} />;
}

/** "2 Dec", the day a price record starts, by the chain's clock in UTC. */
// eslint-disable-next-line react-refresh/only-export-components
export const stainsSince = (s: PriceStays): string => new Date(s.since * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
