// How deep a pool is drawn (owner's pick 19, 2026-12-16: "a pool's page is as deep as its money").
// One plain scale for every pool on every screen, so two pools are compared by scrolling: the same
// dollars are always the same pixels, and nothing is rounded up to look fuller.
import { JUPITER_SIZE_USD } from './poolList';

/** Dollars to a pixel: $1,000 is 50 px. */
export const USD_PER_PX = 20;
/** The deepest drawing. A pool past it is drawn to here and says it goes on. */
export const DEEPEST_USD = 12_000;
/** Under this it is said to be a puddle. */
export const PUDDLE_USD = 100;

export interface PoolDepth {
  usd: number;
  /** The water's height, in pixels. */
  px: number;
  /** A line each $1,000 down, above the floor. */
  marks: readonly { usd: number; px: number }[];
  /** Where it is about the size Jupiter looks for (poolList.ts), when it is that deep. */
  jupiterPx: number | null;
  puddle: boolean;
  /** Deeper than the drawing goes. */
  cut: boolean;
}

export function poolDepth(usd: number): PoolDepth | null {
  if (!Number.isFinite(usd) || usd < 0) return null;
  const drawn = Math.min(usd, DEEPEST_USD);
  const marks: { usd: number; px: number }[] = [];
  // None within a label's height of the floor, which says its own figure, nor on Jupiter's line.
  for (let v = 1_000; v <= drawn - 14 * USD_PER_PX; v += 1_000) if (v !== JUPITER_SIZE_USD) marks.push({ usd: v, px: v / USD_PER_PX });
  return {
    usd,
    px: drawn / USD_PER_PX,
    marks,
    jupiterPx: usd >= JUPITER_SIZE_USD ? JUPITER_SIZE_USD / USD_PER_PX : null,
    puddle: usd < PUDDLE_USD,
    cut: usd > DEEPEST_USD,
  };
}
