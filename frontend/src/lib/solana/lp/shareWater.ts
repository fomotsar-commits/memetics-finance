// A share of a pool, drawn (owner's picks 22 and 23, 2026-12-16): a dashed outline of what went in,
// the water there now, the fees as a layer of their own on top, and a jar the fees drip into.
//
// Everything is a height in the pairing coin AT THE PRICE NOW, one scale for both coins. In a pool
// like ours the two sides are always worth the same, so the water lies level; what was put in does
// not, once the price has moved, and the step between them is what the price did. Nothing here is
// a new figure: each part is the ledger's own (ledger.ts), and the rows under it say them.
import { isqrt } from './liquidityMath';
import { eps, type LedgerFigures } from './ledger';
import type { PoolView } from './poolFinder';

/** Parts of the tallest column, 0 to 1. */
export interface WaterSide { put: number; kept: number; fees: number; out: number }

export interface ShareWater {
  coin: WaterSide;
  token: WaterSide;
  /** The fees still in the share, in the coin's base units: what the layer stands for. */
  feesIn: bigint;
}

/** Liquidity units, in the coin at the price now (ledger.ts `valueOfLiquidity`). */
const liquidityWorth = (liq: bigint, view: PoolView): bigint => (2n * isqrt(liq * liq * view.quoteReserve * view.tokenReserve)) / view.tokenReserve;

export function shareWater(f: LedgerFigures, view: PoolView): ShareWater | null {
  const { quoteReserve: Rc, tokenReserve: Rt } = view;
  if (Rc <= 0n || Rt <= 0n) return null;
  const inCoin = (token: bigint) => (token * Rc) / Rt;
  const worth = f.worthNow.coin + inCoin(f.worthNow.token);
  // Fees still in: what the share holds past the liquidity that was put in. A claim took the rest out.
  const past = worth - liquidityWorth(f.basis, view);
  const feesIn = past > eps(view) ? past : 0n;
  const half = feesIn / 2n;
  const side = (put: bigint, now: bigint, out: bigint) => ({ put, now, out, fees: half < now ? half : now });
  const c = side(f.putIn.coin, f.worthNow.coin, f.takenOut?.coin ?? 0n);
  const t = side(inCoin(f.putIn.token), inCoin(f.worthNow.token), inCoin(f.takenOut?.token ?? 0n));
  const top = [c.put, c.now + c.out, t.put, t.now + t.out].reduce((a, b) => (b > a ? b : a), 0n);
  if (top <= 0n) return null;
  const part = (x: bigint) => Number((x * 1_000_000n) / top) / 1e6;
  const drawn = (s: typeof c): WaterSide => ({ put: part(s.put), kept: part(s.now - s.fees), fees: part(s.fees), out: part(s.out) });
  return { coin: drawn(c), token: drawn(t), feesIn };
}

/** When the pool's own record says it was last traded, or null when it was not read or never was. */
export function tradedAt(view: PoolView): bigint | null {
  return view.history.kind === 'ok' && view.history.obs.initialized ? view.history.obs.lastUpdate : null;
}

/**
 * What `shares` grew by between two reads of their pool, in the coin at the later price: your part
 * of the trades that landed in between. A pool's liquidity per share only rises when it is traded
 * (or sent coins), so with no newer trade on its record, or a pool of another address, it is nothing:
 * never a minus, and never a deposit's rounding.
 */
export function dripBetween(was: PoolView, now: PoolView, shares: bigint): bigint {
  const t0 = tradedAt(was);
  const t1 = tradedAt(now);
  if (was.address !== now.address || t1 === null || (t0 !== null && t1 <= t0)) return 0n;
  const s0 = was.snapshot.pool.lpSupply;
  const s1 = now.snapshot.pool.lpSupply;
  if (s0 <= 0n || s1 <= 0n || shares <= 0n || now.tokenReserve <= 0n) return 0n;
  // A thousand million times finer than one share unit, so a small share's part is not rounded away.
  const FINE = 10n ** 9n;
  const per = (v: PoolView, s: bigint) => (isqrt(v.quoteReserve * v.tokenReserve * FINE * FINE) * shares) / s;
  const grown = per(now, s1) - per(was, s0);
  return grown > 0n ? liquidityWorth(grown, now) / FINE : 0n;
}

/** The mark at the jar's brim: the next 1, 2 or 5 above what is in it, in base units. */
export function jarBrim(fees: bigint): bigint {
  if (fees <= 0n) return 1n;
  const unit = 10n ** BigInt(fees.toString().length - 1);
  for (const k of [1n, 2n, 5n, 10n]) if (fees <= (k * unit * 9n) / 10n) return k * unit;
  return 20n * unit;
}
