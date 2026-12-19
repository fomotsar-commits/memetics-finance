// Collapsed-by-default price chart for the swap page's buy token, fed by
// GeckoTerminal (already in the CSP connect-src; see lib/solanaChart.ts).
// No @solana/* imports here, so the solanaPolyfill entry import is NOT needed.
//
// HARD RULE: no market cap / FDV anywhere in this DOM — the Solana surfaces
// deliberately render no market-cap/FDV numbers (house "no-FDV" rule). Only
// the close-price series and its range change are shown.
//
// THE CHART IS A SHORELINE (owner's pick 31, 2026-12-16): the price is water, the window's
// highest and lowest are tide marks on the wall, and with a wallet connected its own trades in
// this pool stand in the water as posts. The trades are GeckoTerminal's tape of the same pool,
// read once on opening through our own edge and sorted HERE by the wallet's address: the
// address is never sent anywhere. The tape holds the last day, so posts are the last day's.
import { useEffect, useId, useState } from 'react';
import {
  chartPoolFor,
  fetchTokenOhlcv,
  rangeChangePct,
  formatChartPrice,
  shoreline,
  yourTrades,
  type ChartTimeframe,
  type OhlcvPoint,
  type ShorePost,
} from '../../lib/solanaChart';
import { CardArt } from '../ui/CardArt';
import { NotRead } from '../ui/NotRead';

const TIMEFRAMES: ChartTimeframe[] = ['1H', '1D', '1W'];
/** Whose tide marks: the window's. */
const WINDOW: Record<ChartTimeframe, string> = { '1H': 'hour', '1D': 'day', '1W': 'week' };

/** The wallet's trades for the posts: not asked (no wallet), being read, read, or not read. */
type Posts = { state: 'none' | 'reading' | 'unread' } | { state: 'read'; posts: ShorePost[] };

// viewBox space; the SVG stretches to 100% width (preserveAspectRatio="none")
// with vectorEffect keeping the stroke at a true 1.5px.
const VIEW_W = 320;
const VIEW_H = 120;

interface PairChartProps {
  /** Base58 SPL mint of the buy token. */
  mint: string;
  symbol: string;
  /** The connected wallet, for its own trades as posts. Compared here, never sent. */
  wallet?: string | null;
}

function PairChartInner({ mint, symbol, wallet = null }: PairChartProps) {
  const waterId = useId();
  const [expanded, setExpanded] = useState(false);
  const [trades, setTrades] = useState<{ key: string; posts: Posts } | null>(null);
  const [tf, setTf] = useState<ChartTimeframe>('1D');
  const [points, setPoints] = useState<OhlcvPoint[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  // Fetch on first expand and on timeframe change while expanded — never while
  // collapsed. All setState runs inside the deferred timeout/promise callbacks
  // (never the synchronous effect body) so it can't trigger cascading renders.
  useEffect(() => {
    if (!expanded) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      setLoading(true);
      setFailed(false);
      fetchTokenOhlcv(mint, tf, ctrl.signal)
        .then((pts) => {
          if (ctrl.signal.aborted) return;
          setPoints(pts);
          setLoading(false);
        })
        .catch((err: unknown) => {
          if (ctrl.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) return;
          setPoints(null);
          setLoading(false);
          setFailed(true);
        });
    }, 0);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [expanded, tf, mint]);

  const hasChart = points !== null && points.length > 0;
  const last = hasChart ? points[points.length - 1] : undefined;
  const chg = hasChart ? rangeChangePct(points) : null;

  // The wallet's own trades, once the chart is open and drawn. Kept with the chart they were read for.
  const from = hasChart ? points[0]!.ts : null;
  const tradesKey = wallet && from !== null ? `${wallet}|${tf}|${from}` : null;
  useEffect(() => {
    if (!expanded || !wallet || from === null || !tradesKey) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      setTrades({ key: tradesKey, posts: { state: 'reading' } });
      void (async (): Promise<Posts> => {
        try {
          const pool = await chartPoolFor(mint, ctrl.signal);
          const { readPoolTradesCached } = await import('../../lib/geckoTerminal/poolTrades');
          const read = await readPoolTradesCached('solana', pool, { signal: ctrl.signal });
          if (read.status !== 'read') return { state: 'unread' };
          return { state: 'read', posts: yourTrades(read.trades, wallet, mint, from, Date.now() / 1000 + 60) };
        } catch {
          return { state: 'unread' };
        }
      })().then((posts) => {
        if (!ctrl.signal.aborted) setTrades({ key: tradesKey, posts });
      });
    }, 0);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [expanded, wallet, from, tradesKey, mint]);
  const posts: Posts = !wallet ? { state: 'none' } : trades?.key === tradesKey ? trades.posts : { state: 'reading' };
  const shore = hasChart ? shoreline(points, posts.state === 'read' ? posts.posts : [], VIEW_W, VIEW_H) : null;
  const drawn = shore?.posts ?? [];

  return (
    <div className="relative isolate rounded-xl overflow-hidden" style={{ background: 'rgba(0,0,0,0.45)', border: '1px solid rgba(255,255,255,0.10)' }}>
      <CardArt pageId="solana-swap" idx={1} />
      <button
        type="button"
        onClick={() => setExpanded((e) => !e)}
        aria-expanded={expanded}
        className="w-full flex items-center justify-between px-3 py-2.5 min-h-[40px] text-left hover:bg-white/5 transition-colors"
      >
        <span className="text-white text-[12px] font-medium">{symbol} price chart</span>
        <span className="text-white/60 text-[12px]" aria-hidden="true">{expanded ? '▴' : '▾'}</span>
      </button>

      {expanded && (
        <div className="px-3 pb-3">
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex gap-1.5" role="group" aria-label="Chart range">
              {TIMEFRAMES.map((t) => {
                const active = tf === t;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTf(t)}
                    aria-pressed={active}
                    className="px-3 py-1.5 min-h-[40px] rounded-full text-white text-[10px] font-medium transition-colors"
                    style={{
                      background: active ? 'var(--color-stan)' : 'rgba(0,0,0,0.45)',
                      border: active ? '1px solid var(--color-stan)' : '1px solid rgba(255,255,255,0.12)',
                    }}
                  >
                    {t}
                  </button>
                );
              })}
            </div>
            {last && (
              <div className="text-right min-w-0">
                <div className="text-white text-[13px] font-mono font-medium truncate">{formatChartPrice(last.close)}</div>
                {chg !== null && (
                  <div className={`text-[10px] font-mono ${chg >= 0 ? 'text-success' : 'text-red-300'}`}>
                    {chg >= 0 ? '+' : ''}{chg.toFixed(2)}%
                  </div>
                )}
              </div>
            )}
          </div>

          {loading && !hasChart ? (
            <div className="h-[120px] rounded-lg animate-pulse" style={{ background: 'rgba(255,255,255,0.06)' }} aria-label="Loading chart" />
          ) : hasChart && shore ? (
            <div
              className="shore"
              data-testid="pair-chart-shore"
              role="img"
              aria-label={`${symbol} price, past ${WINDOW[tf]}: high ${formatChartPrice(shore.high.value)}, low ${formatChartPrice(shore.low.value)}, now ${formatChartPrice(last!.close)}.${drawn.length ? ` Your trades: ${drawn.map((p) => `${p.side === 'buy' ? 'bought' : 'sold'}${p.read ? ` at ${formatChartPrice(p.price!)}` : ''}`).join(', ')}.` : ''}`}
            >
              <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} preserveAspectRatio="none" className="shore-svg" aria-hidden="true">
                <defs>
                  <linearGradient id={waterId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#2f9db3" stopOpacity="0.85" />
                    <stop offset="1" stopColor="#071a2d" stopOpacity="0.95" />
                  </linearGradient>
                </defs>
                <path d={shore.water} fill={`url(#${waterId})`} stroke="none" />
                <path d={shore.surface} fill="none" stroke="#aeeef8" strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
              </svg>
              <i className="shore-tide" data-k="high" style={{ top: `${shore.high.at * 100}%` }} data-t={`${WINDOW[tf]}’s high ${formatChartPrice(shore.high.value)}`} />
              <i className="shore-tide" data-k="low" style={{ top: `${shore.low.at * 100}%` }} data-t={`low ${formatChartPrice(shore.low.value)}`} />
              {drawn.map((p, i) => (
                <i key={i} className="shore-post" data-side={p.side} data-read={p.read ? '' : undefined} style={{ left: `clamp(7px, ${(p.x * 100).toFixed(3)}%, calc(100% - 7px))`, top: `${p.top * 100}%` }} />
              ))}
            </div>
          ) : failed || points !== null ? (
            // New tokens often have no indexed pool yet — one honest line, no
            // fake flatline.
            <p className="text-white/60 text-[12px] py-4 text-center">Chart unavailable for this pair.</p>
          ) : null}

          {hasChart && (
            <p className="shore-say" data-testid="pair-chart-posts">
              {posts.state === 'read'
                ? drawn.length
                  ? <>Posts: your {drawn.length === 1 ? 'trade' : `${drawn.length} trades`} in this pool, <span className="shore-key" data-k="buy">bought</span> <span className="shore-key" data-k="sell">sold</span></>
                  : 'None of your trades in this pool in the last day.'
                : posts.state === 'unread'
                  ? <NotRead>your trades not read</NotRead>
                  : posts.state === 'reading' ? 'Reading your trades…' : null}
            </p>
          )}
          <p className="text-white/55 text-[10px] mt-1.5">data: GeckoTerminal</p>
        </div>
      )}
    </div>
  );
}

export function PairChart({ mint, symbol, wallet }: PairChartProps) {
  // key={mint} remounts the inner component when the buy token changes, which
  // resets to collapsed, clears the series, and aborts any in-flight fetch —
  // no setState in render or in a synchronous effect body needed.
  return <PairChartInner key={mint} mint={mint} symbol={symbol} wallet={wallet} />;
}
