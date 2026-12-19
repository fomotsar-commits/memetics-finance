// A machine for each order (owner's pick 18, 2026-12-16): a limit floats, DCA drips, VWAP turns a
// wheel and Buy all fills its glasses. The swap's own tank is SwapTank.tsx. Each draws figures its
// form already has (lib/swapTank/machines.ts); none reads anything or decides anything, and each is
// a picture beside the words, which stay. Reduced motion gets the same pictures, still.

import type { CSSProperties } from 'react';
import { NotRead } from '../ui/NotRead';
import { rateText, type DripPlan, type FloatPlan, type GlassPlan, type PaddleState, type WheelPlan } from '../../lib/swapTank/machines';

const pct = (v: number) => `${(v * 100).toFixed(2)}%`;

/* ── A limit floats ───────────────────────────────────────────────────────────────────────── */

/**
 * The market as water and your price as a float. Above the water it waits for the price to rise
 * to it; on or under the water the market already pays it. `others`: your open orders on this pair.
 */
export function LimitFloat({ plan, others, pay, buy, market, limit }: {
  plan: FloatPlan;
  others: readonly number[];
  pay: string;
  buy: string;
  market: number | null;
  limit: number | null;
}) {
  if (plan.kind === 'none' && others.length === 0) return null;
  const read = plan.kind === 'read';
  const say =
    plan.kind === 'read'
      ? plan.side === 'above'
        ? `Fills if 1 ${pay} reaches ${rateText(limit!)} ${buy}: ${plan.gapPct.toFixed(1)}% above now.`
        : plan.side === 'at'
          ? 'At the market now.'
          : 'Below the market now, so it can fill at once.'
      : null;
  return (
    <figure className="lfl" data-testid="limit-float" data-side={plan.kind === 'read' ? plan.side : plan.kind}>
      <div
        className="lfl-tank"
        role="img"
        aria-label={read && market !== null && limit !== null ? `The market: 1 ${pay} = ${rateText(market)} ${buy}. Your price: ${rateText(limit)} ${buy}. ${say}` : 'Your price, over a market price that was not read.'}
      >
        {read ? (
          <i className="lfl-water" style={{ height: pct(plan.water) }}>
            <b className="lfl-now" data-t={`now ${rateText(market!)}`} />
          </i>
        ) : (
          <i className="lfl-water" data-unread="" style={{ height: '50%' }} />
        )}
        {others.map((h, i) => (
          <i key={i} className="lfl-float" data-other="" style={{ bottom: pct(h) }} />
        ))}
        {plan.kind === 'read' && (
          <i className="lfl-float" style={{ bottom: pct(plan.float) }}>
            <b className="lfl-yours" data-t={`yours ${rateText(limit!)}`} />
          </i>
        )}
        {plan.kind === 'unread' && (
          <i className="lfl-float" style={{ bottom: '75%' }}>
            <b className="lfl-yours" data-t={`yours ${rateText(plan.limit)}`} />
          </i>
        )}
      </div>
      <figcaption className="lfl-say">
        {say ?? (plan.kind === 'unread' ? <NotRead>market price not read</NotRead> : null)}
        {others.length > 0 && <span className="lfl-others">{others.length === 1 ? 'Grey: your open order.' : `Grey: your ${others.length} open orders.`}</span>}
      </figcaption>
    </figure>
  );
}

/* ── DCA drips ────────────────────────────────────────────────────────────────────────────── */

/** A tap holding the buys still to come, over a glass of the buys done. `running`: drip now and then. */
export function DcaDrip({ plan, each, compact, running }: { plan: DripPlan | null; each?: string; compact?: boolean; running?: boolean }) {
  if (!plan) {
    return (
      <span className="drip" data-compact={compact ? '' : undefined} data-testid="dca-drip" data-state="unread">
        <NotRead>buys not read</NotRead>
      </span>
    );
  }
  const shown = Math.min(plan.left, 24);
  const label = `${plan.fallen} of ${plan.drops} buys done, ${plan.left} left${each ? `, ${each} each` : ''}.`;
  return (
    <figure className="drip" data-compact={compact ? '' : undefined} data-testid="dca-drip" data-running={running && plan.left > 0 ? '' : undefined} role="img" aria-label={label}>
      <span className="drip-tap" aria-hidden="true">
        {Array.from({ length: shown }, (_, i) => <i key={i} />)}
      </span>
      <span className="drip-glass" aria-hidden="true">
        <i style={{ height: pct(plan.drops ? plan.fallen / plan.drops : 0) }} />
        {/* A mark for every buy, so the glass is read in buys. */}
        {Array.from({ length: Math.min(plan.drops, 24) - 1 }, (_, i) => <u key={i} style={{ bottom: pct((i + 1) / Math.min(plan.drops, 24)) }} />)}
      </span>
      {!compact && <figcaption className="drip-say">{plan.fallen === 0 ? `${plan.drops} drops${each ? ` of ${each}` : ''}` : label}</figcaption>}
    </figure>
  );
}

/* ── VWAP turns a wheel ───────────────────────────────────────────────────────────────────── */

const PADDLE_WORD: Record<PaddleState, string> = { waiting: 'waiting', sending: 'sending', unconfirmed: 'sent, not confirmed', filled: 'filled', missed: 'missed' };

/** One paddle a slice, round a hub; the wheel has turned as far as the order has filled. */
export function VwapWheel({ plan, turning }: { plan: WheelPlan; turning?: boolean }) {
  const n = plan.paddles.length;
  if (n === 0) return null;
  const counts = plan.paddles.reduce<Partial<Record<PaddleState, number>>>((c, s) => ({ ...c, [s]: (c[s] ?? 0) + 1 }), {});
  const label = `A wheel of ${n} slices: ${(Object.keys(counts) as PaddleState[]).map((k) => `${counts[k]} ${PADDLE_WORD[k]}`).join(', ')}.`;
  return (
    <figure className="wheel" data-testid="vwap-wheel" data-turning={turning ? '' : undefined} role="img" aria-label={label}>
      <svg viewBox="-60 -60 120 120" aria-hidden="true">
        <g className="wheel-turn" style={{ '--turn': `${plan.turn * 360}deg` } as CSSProperties}>
          <circle r="44" className="wheel-rim" />
          {plan.paddles.map((s, i) => {
            const a = (i / n) * 360;
            return (
              <g key={i} transform={`rotate(${a})`}>
                <line x1="0" y1="-8" x2="0" y2="-44" className="wheel-spoke" />
                <rect x="-5" y="-57" width="10" height="16" rx="1.5" className="wheel-paddle" data-s={s} />
              </g>
            );
          })}
          <circle r="8" className="wheel-hub" />
        </g>
      </svg>
      <i className="wheel-race" aria-hidden="true" />
    </figure>
  );
}

/* ── Buy all fills its glasses ────────────────────────────────────────────────────────────── */

const GLASS_WORD: Record<GlassPlan['state'], string> = {
  planned: 'to buy',
  pouring: 'buying',
  bought: 'bought',
  unconfirmed: 'sent, not confirmed',
  failed: 'not bought',
  out: 'not in this order',
};

/** One glass a coin: the line is its share of the order, and it fills as the coin is bought. */
export function BasketGlasses({ glasses }: { glasses: readonly GlassPlan[] }) {
  if (glasses.length === 0) return null;
  return (
    <ul className="glasses" data-testid="island-basket-glasses" aria-label="Each coin’s glass">
      {glasses.map((g) => (
        <li key={g.key} className="glass" data-s={g.state} data-testid={`island-basket-glass-${g.key}`} aria-label={`${g.symbol}: ${GLASS_WORD[g.state]}`}>
          <span className="glass-cup" aria-hidden="true">
            <i className="glass-water" style={{ height: pct(g.level * 0.86) }} />
            <i className="glass-line" style={{ bottom: pct(g.level * 0.86) }} />
          </span>
          <b className="glass-name" aria-hidden="true">{g.symbol}</b>
        </li>
      ))}
    </ul>
  );
}
