import { EDITORIAL_INK } from '../../../lib/editorial';
import { stripLayout } from '../../../lib/solana/clmm/rangeStrip';
import { monoWidth, placeLabels, sideWithRoom } from '../../../lib/markLabels';
import { useDrawWidth } from '../../../hooks/useDrawWidth';
import type { PriceStays } from '../../../lib/solana/lp/priceStains';
import { StainWall, stainsSince } from '../../ui/StainWall';

const GREEN = '#22c55e';
const AMBER = '#f08a6b';
// A mark's label: 10 px capitals, tracked 0.14em, 6 px off its line. Its width is estimated the
// way the other instruments' labels are (lib/markLabels.ts), plus the tracking.
const MARK_FONT = 10;
const MARK_GAP = 6;
const markWidth = (text: string) => monoWidth(text, MARK_FONT) + text.length * MARK_FONT * 0.14;

/**
 * The range, drawn: the price the range starts from (a pool's own, or a new pool's opening
 * price; green), the market's (cream) and the picked range as a band, on one log axis
 * (rangeStrip.ts). Only prices the card already shows are drawn, and one sentence says it all
 * to a screen reader. The band moves as the range does. From PR #978's strip.
 *
 * The range is a pair of lock gates (owner's pick 20, 2026-12-16): while the price stands between them
 * they are open and the water there is lit, and when it leaves them they shut. On the wall above the
 * water, with `stays`, the stains of where the price has been (pick 21), so a range is picked against
 * what the price really did. `held`: a position the wallet has; `where` is then the chain's own word on
 * it (read.ts `rangeStatus`), and the card beside it says whether it earns.
 */
export function RangeStrip(p: {
  now: number;
  market: number | null;
  lo: number | null;
  hi: number | null;
  /** What `now` is, as a sentence starts it ("This pool’s price") and as its mark says it ("this pool"). */
  nowName: string;
  nowMark: string;
  /** The same prices as the card's rows write them. */
  words: { now: string; market: string | null; lo: string | null; hi: string | null; unit: string };
  stays?: PriceStays | null;
  held?: { where: 'inside' | 'below' | 'above' };
}) {
  const [box, W] = useDrawWidth();
  const s = stripLayout({ now: p.now, market: p.market, lo: p.lo, hi: p.hi });
  if (!s) return null;
  const where = p.held?.where ?? s.where;
  const nowColor = where === null || where === 'inside' ? GREEN : AMBER;
  // Each label goes right of its line, else left of it, else beside the other price's line: the
  // first place where all of it fits and no line runs through it (a pool's price sits close to
  // the market's). Failing all, the side with room, kept whole. The two labels never meet: one
  // is at the top, one at the foot.
  const labelLeft = (at: number, text: string, other: number | null) => {
    const x = (at / 100) * W;
    const o = other === null ? null : (other / 100) * W;
    const width = markWidth(text);
    const clearOf = (left: number, line: number) => line < left - 1 || line > left + width + 1;
    const ok = (left: number) => left >= 4 && left + width <= W - 4 && clearOf(left, x) && (o === null || clearOf(left, o));
    const tries = [x + MARK_GAP, x - MARK_GAP - width, ...(o === null ? [] : [o + MARK_GAP, o - MARK_GAP - width])];
    const found = tries.find(ok);
    if (found !== undefined) return found;
    const [left = x] = placeLabels([{ at: x, width, side: sideWithRoom(x, width, W, 'right', MARK_GAP) }], W, MARK_GAP);
    return left;
  };
  const w = p.words;
  const range = s.band && w.lo && w.hi ? `your range, ${w.lo} to ${w.hi}` : null;
  const label = [
    `${p.nowName}, ${w.now}${range ? `, is ${where === 'inside' ? 'inside' : where === 'below' ? 'below' : 'above'} ${range}` : ''}.`,
    s.market !== null && w.market ? `The market price is ${w.market}.` : '',
  ]
    .join(' ')
    .trim();
  return (
    <figure data-testid="range-strip" data-where={where ?? 'none'} className="m-0">
      <div role="img" aria-label={label} className="rgate">
        <div aria-hidden="true" className="rgate-wall">{p.stays && <StainWall stays={p.stays} from={s.axis.from} to={s.axis.to} />}</div>
        <i aria-hidden="true" className="rgate-water" />
        {s.band && (
          <div data-testid="range-strip-band" aria-hidden="true" className="rgate-band" data-shut={where === 'inside' ? undefined : ''} style={{ left: `${s.band.from}%`, width: `${s.band.to - s.band.from}%` }}>
            <i className="rgate-lit" />
            <i className="rgate-gate" />
            <i className="rgate-gate" data-right="" />
          </div>
        )}
        <i aria-hidden="true" className="rgate-float" style={{ left: `${s.now}%`, background: nowColor }} />
        <div ref={box} aria-hidden="true" className="absolute inset-0">
          {s.market !== null && <Mark at={s.market} left={labelLeft(s.market, 'market', s.now)} color={EDITORIAL_INK} label="market" low />}
          <Mark at={s.now} left={labelLeft(s.now, p.nowMark, s.market)} color={nowColor} label={p.nowMark} />
        </div>
      </div>
      {!p.held && (
        <figcaption className="mt-1.5 flex justify-between gap-3 font-mono text-[11px] tracking-[0.06em] text-[#f5e4b8]/70">
          <span>{where === 'inside' ? 'in range: earning from the first swap' : where ? 'out of range now: earns once the price reaches it' : 'pick a range to see it here'}</span>
          <span className="hidden sm:inline">{w.unit}, log scale</span>
        </figcaption>
      )}
      {p.stays && <p className="mt-1 text-[11px] text-white/65" data-testid="range-strip-stains">Stains: where the price has been since {stainsSince(p.stays)}. The darker, the longer.</p>}
    </figure>
  );
}

/** A price's line across the strip, and its label `left` px from the strip's left edge. */
function Mark({ at, left, color, label, low = false }: { at: number; left: number; color: string; label: string; low?: boolean }) {
  return (
    <>
      <span className="absolute inset-y-0 w-px" style={{ left: `${at}%`, background: color }} />
      <span
        data-testid={low ? 'range-strip-label-market' : 'range-strip-label-now'}
        className={`absolute ${low ? 'bottom-1' : 'top-1'} whitespace-nowrap font-mono text-[10px] uppercase tracking-[0.14em]`}
        // Its own dark ground, drawn outside its box so no label is placed any differently: it is read on plaster, water and gate alike.
        style={{ left, color, background: '#05080f', boxShadow: '0 0 0 3px #05080f' }}
      >
        {label}
      </span>
    </>
  );
}
