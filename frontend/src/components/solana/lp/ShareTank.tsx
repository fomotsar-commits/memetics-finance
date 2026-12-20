import { useState } from 'react';
import type { PoolView } from '../../../lib/solana/lp/poolFinder';
import { LEDGER_COPY, type LedgerFigures, type LedgerUnits } from '../../../lib/solana/lp/ledger';
import { useLivePool } from '../../../lib/solana/lp/livePools';
import { dripBetween, jarBrim, shareWater, tradedAt, type WaterSide } from '../../../lib/solana/lp/shareWater';

/**
 * A share of a pool as water (owner's picks 22 and 23, 2026-12-16): a dashed outline of what was put in
 * stands behind what is there now, the fees are a layer of their own on top, and beside it a jar that
 * takes a drip each time a trade lands. Every height is the ledger's own figure (shareWater.ts), and
 * the rows under it say them in words, so the drawing is decoration to a reader; what dripped in since
 * the page opened is said only here, and is text.
 *
 * Key it by the shares held: other shares are another drawing.
 */
export function ShareTank({ figures, view, units, tokenName }: { figures: LedgerFigures; view: PoolView; units: LedgerUnits; tokenName: string }) {
  const drip = useDrip(view, figures.provenShares);
  const water = shareWater(figures, view);
  if (!water) return null;
  const earned = figures.growth.kind === 'amount' && figures.growth.coin > 0n ? figures.growth.coin : 0n;
  const jar = earned + drip.sinceRead;
  const brim = jarBrim(jar);
  const level = jar > 0n ? Number((jar * 10_000n) / brim) / 10_000 : 0;
  return (
    <div className="stk" data-testid="lp-share-tank">
      <div className="stk-row">
        <div className="stk-tank" aria-hidden="true">
          <Column side={water.coin} name={view.quote.symbol} />
          <Column side={water.token} name={tokenName} />
        </div>
        <div className="stk-jar" aria-hidden="true" data-testid="lp-fee-jar">
          <span className="stk-brim" data-t={units.coin(brim)} data-dry={jar > 0n ? undefined : ''} />
          <span className="stk-glass">
            <i className="stk-fees" style={{ height: `${level * 100}%` }} />
            {drip.drops > 0 && <i key={drip.drops} className="stk-drop" data-testid="lp-fee-drop" />}
          </span>
        </div>
      </div>
      <ul className="stk-key">
        <li data-k="put">Went in</li>
        <li data-k="now">Now</li>
        {figures.takenOut && <li data-k="out">Came out</li>}
        <li data-k="fees">Fees{jar > 0n ? '' : ` ${LEDGER_COPY.noneYet}`}</li>
      </ul>
      {drip.sinceOpen > 0n && (
        <p className="stk-live" data-testid="lp-fee-drip">
          +{units.coin(drip.sinceOpen)} since you opened this page
        </p>
      )}
    </div>
  );
}

/** One coin's half of the tank, in parts of the tallest column. */
function Column({ side, name }: { side: WaterSide; name: string }) {
  const h = (x: number) => `${x * 100}%`;
  return (
    <div className="stk-col">
      <i className="stk-water" style={{ height: h(side.kept) }} />
      <i className="stk-layer" data-some={side.fees > 0 ? '' : undefined} style={{ height: h(side.fees), bottom: h(side.kept) }} />
      <i className="stk-out" style={{ height: h(side.out), bottom: h(side.kept + side.fees) }} />
      <i className="stk-put" style={{ height: h(side.put) }} />
      <span className="stk-name" data-t={name} />
    </div>
  );
}

/**
 * What the share's pool has paid it while the page is open: the pool as the row read it, then as All
 * pools reads it every 30 seconds. One drop for each read that found a newer trade.
 */
function useDrip(view: PoolView, shares: bigint): { sinceOpen: bigint; sinceRead: bigint; drops: number } {
  const live = useLivePool(view.address);
  const [seen, setSeen] = useState({ last: view, total: 0n, drops: 0 });
  let now = seen;
  for (const next of [view, live]) {
    if (!next || next === now.last || (tradedAt(next) ?? 0n) <= (tradedAt(now.last) ?? 0n)) continue;
    const part = dripBetween(now.last, next, shares);
    now = { last: next, total: now.total + part, drops: now.drops + (part > 0n ? 1 : 0) };
  }
  if (now !== seen) setSeen(now);
  return { sinceOpen: now.total, sinceRead: dripBetween(view, now.last, shares), drops: now.drops };
}
