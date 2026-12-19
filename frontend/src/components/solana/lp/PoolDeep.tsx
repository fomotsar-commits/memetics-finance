import type { PoolView } from '../../../lib/solana/lp/poolFinder';
import type { PoolHealth } from '../../../lib/solana/lp/poolHealth';
import { formatSolPrice, usdText } from '../../../lib/solana/lp/format';
import { useLiveList } from '../../../lib/solana/lp/livePools';
import { DEEPEST_USD, poolDepth } from '../../../lib/solana/lp/poolDepth';
import { JUPITER_SIZE_USD, poolWorthUsd } from '../../../lib/solana/lp/poolList';
import { poolStays, staysEnds } from '../../../lib/solana/lp/priceStains';
import { NotRead } from '../../ui/NotRead';
import { StainWall, stainsSince } from '../../ui/StainWall';
import { usePriceSide } from './priceSide';

/**
 * A pool's page is as deep as its money (owner's picks 19 and 21, 2026-12-16): under its card the pool
 * itself, cut open. On the wall above the water, where its price has been; then the water, as deep as
 * its dollars on the one scale every pool is drawn to (poolDepth.ts), and the floor. It hangs below the
 * card, never in it: the card keeps its height and its picture.
 *
 * No call of its own: the price record comes with the pool, the dollars from All pools' own read
 * (livePools.ts). A depth that was not worked out is hatched, never a dry pool.
 */
export function PoolDeep({ view, price, chainNow }: { view: PoolView; price: PoolHealth['price']; chainNow: bigint | null }) {
  const list = useLiveList();
  const turned = usePriceSide() === 'coin';
  const usd = list?.usd ? poolWorthUsd(view, list.usd) : null;
  const dry = view.quoteReserve === 0n && view.tokenReserve === 0n;
  const depth = dry ? poolDepth(0) : usd === null ? null : poolDepth(usd);
  const reading = depth === null && (list === null || list.state === 'reading');
  return (
    <li className="pdeep" data-testid="lp-pool-depth" data-depth={depth ? 'read' : reading ? 'reading' : 'unread'} data-pool={view.address}>
      <Wall view={view} price={price} chainNow={chainNow} turned={turned} />
      <div className="pdeep-water" data-cut={depth?.cut ? '' : undefined} style={{ height: depth ? depth.px : 72 }} aria-hidden="true">
        {depth && depth.px >= 24 && <i className="pdeep-air" />}
        {depth?.marks.map((m) => (
          <span key={m.usd} className="pdeep-mark" data-t={usdText(m.usd)} style={{ top: m.px }} />
        ))}
        {depth?.jupiterPx != null && <span className="pdeep-jup" data-t={`${usdText(JUPITER_SIZE_USD)}: about the size Jupiter looks for`} style={{ top: depth.jupiterPx }} />}
      </div>
      <p className="pdeep-floor">
        {depth ? (
          dry ? (
            'Dry: nothing in it.'
          ) : depth.puddle ? (
            <>
              <b>{usdText(depth.usd)} deep.</b> A puddle.
            </>
          ) : (
            <>
              <b>{usdText(depth.usd)} deep.</b> {depth.cut ? `Drawn down to ${usdText(DEEPEST_USD)}; it goes on. ` : ''}The deeper the water, the less a trade moves it.
            </>
          )
        ) : reading ? (
          'Reading how deep it is…'
        ) : (
          <NotRead>{list?.state === 'read' ? 'Depth not worked out: no dollar price for one of its coins.' : 'Depth not read just now.'}</NotRead>
        )}
      </p>
    </li>
  );
}

/** The wall above the water: stains where the price stood, a float at the price now, a thin line at the market's. */
function Wall({ view, price, chainNow, turned }: { view: PoolView; price: PoolHealth['price']; chainNow: bigint | null; turned: boolean }) {
  const now = 'pool' in price ? price.pool : null;
  const market = 'against' in price && price.against === 'outside' ? price.reference : null;
  const stays = poolStays(view, chainNow);
  const ends = stays ? staysEnds(stays) : null;
  const prices = [now, market, ends?.lo, ends?.hi].filter((x): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0);
  const unread = view.history.kind !== 'ok';
  if (prices.length === 0) return <div className="pdeep-wall" data-unread={unread ? '' : undefined} />;
  // A log scale with room at both ends, so equal moves up and down are equal steps.
  const logs = prices.map(Math.log);
  const pad = Math.max((Math.max(...logs) - Math.min(...logs)) * 0.12, Math.log(1.03));
  const from = Math.exp(Math.min(...logs) - pad);
  const to = Math.exp(Math.max(...logs) + pad);
  const at = (x: number) => {
    const p = (Math.log(x / from) / Math.log(to / from)) * 100;
    return `${turned ? 100 - p : p}%`;
  };
  const word = (x: number) => formatSolPrice(turned ? 1 / x : x);
  const [left, right] = turned ? [to, from] : [from, to];
  return (
    <>
      <p className="pdeep-say">
        {unread ? (
          <NotRead>Where its price has been was not read.</NotRead>
        ) : stays ? (
          `Stains: where its price has been since ${stainsSince(stays)}. The darker, the longer.`
        ) : (
          'No trade yet, so the wall is clean.'
        )}
        {now !== null && (
          <span className="pdeep-key">
            {' '}
            <i data-k="now" />
            now{' '}
            {market !== null && (
              <>
                <i data-k="market" />
                market
              </>
            )}
          </span>
        )}
      </p>
      <div className="pdeep-wall" data-unread={unread ? '' : undefined} aria-hidden="true">
        {stays && <StainWall stays={stays} from={from} to={to} turned={turned} />}
        {market !== null && <span className="pdeep-market" style={{ left: at(market) }} />}
        {now !== null && <i className="pdeep-float" data-testid="lp-pool-float" style={{ left: at(now) }} />}
        <span className="pdeep-end" data-t={word(left)} />
        <span className="pdeep-end" data-t={word(right)} data-right="" />
      </div>
    </>
  );
}
