// A share drawn as water, and its jar: the drop falls on a newer trade and on nothing else.
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { ledgerFigures, ledgerUnits, type LedgerEntry } from '../../../lib/solana/lp/ledger';
import { isqrt } from '../../../lib/solana/lp/liquidityMath';
import { publishLiveList } from '../../../lib/solana/lp/livePools';
import { decodeObservationState } from '../../../lib/solana/lp/ownPrice';
import type { PoolView } from '../../../lib/solana/lp/poolFinder';
import { buildPool, key, observationBytes, viewOf } from '../../../lib/solana/lp/testkit.fixture';
import { ShareTank } from './ShareTank';

const SOL = 10n ** 9n;
const TOK = 10n ** 6n;
const MINT = key();
const ADDRESS = key();
const S = isqrt(100n * SOL * 100_000n * TOK);
const MINE = S / 10n;
const IN: LedgerEntry = { kind: 'deposit', signature: 's', slot: 1, blockTime: 1, final: true, lp: MINE, token: 10_000n * TOK, coin: 10n * SOL, lpBefore: 0n };

function pool(sol: bigint, tok: bigint, traded: bigint, shares = S): PoolView {
  const b = buildPool({ plain: true, mint: MINT, address: ADDRESS, configIndex: 1, quoteReserve: sol, tokenReserve: tok, lpSupply: shares });
  return viewOf(b, { sol, tok, history: { kind: 'ok', obs: decodeObservationState(observationBytes({ pool: b.address, lastUpdate: traded }))! } });
}
function tank(view: PoolView) {
  const r = ledgerFigures([IN], view, MINE);
  if (r.kind !== 'ok') throw new Error(r.kind);
  return <ShareTank figures={r.figures} view={view} units={ledgerUnits(view)} tokenName="CORN" />;
}
const listReads = (v: PoolView) => act(() => publishLiveList({ state: 'read', views: new Map([[v.address, v]]), usd: null }));

afterEach(() => {
  cleanup();
  act(() => publishLiveList(null));
});

describe('a share, drawn', () => {
  it('says in words what each part is, and "none yet" for a jar with nothing in it', () => {
    render(tank(pool(100n * SOL, 100_000n * TOK, 100n)));
    expect([...screen.getByTestId('lp-share-tank').querySelectorAll('li')].map((x) => x.textContent)).toEqual(['Went in', 'Now', 'Fees none yet']);
    expect(screen.queryByTestId('lp-fee-drop')).toBeNull();
    expect(screen.queryByTestId('lp-fee-drip')).toBeNull();
  });

  it('a trade in a later read of the list drops into the jar, says how much since the page opened, and the next adds to it', () => {
    render(tank(pool(100n * SOL, 100_000n * TOK, 100n)));
    listReads(pool(101n * SOL, 101_000n * TOK, 130n));
    const first = screen.getByTestId('lp-fee-drop');
    expect(screen.getByTestId('lp-fee-drip').textContent).toMatch(/^\+0\.(19999\d+|2) SOL since you opened this page$/);
    listReads(pool(102n * SOL, 102_000n * TOK, 160n));
    expect(screen.getByTestId('lp-fee-drip').textContent).toMatch(/^\+0\.(39\d+|4) SOL since you opened this page$/);
    // A new drop, drawn afresh, so it falls again.
    expect(screen.getByTestId('lp-fee-drop')).not.toBe(first);
  });

  it('a read with no newer trade drops nothing, however the pool changed, nor does the same read twice', () => {
    render(tank(pool(100n * SOL, 100_000n * TOK, 100n)));
    listReads(pool(150n * SOL, 150_000n * TOK, 100n, (S * 3n) / 2n));
    expect(screen.queryByTestId('lp-fee-drop')).toBeNull();
    const traded = pool(101n * SOL, 101_000n * TOK, 130n);
    listReads(traded);
    const said = screen.getByTestId('lp-fee-drip').textContent;
    const drop = screen.getByTestId('lp-fee-drop');
    listReads(traded);
    expect(screen.getByTestId('lp-fee-drip').textContent).toBe(said);
    expect(screen.getByTestId('lp-fee-drop')).toBe(drop);
  });

  it('when the row itself reads the pool again, the fees are counted once', () => {
    const later = pool(101n * SOL, 101_000n * TOK, 130n);
    const { rerender } = render(tank(pool(100n * SOL, 100_000n * TOK, 100n)));
    listReads(later);
    // 0.2 SOL in a jar whose brim is the next round figure over it, 0.5: four tenths full, and still four tenths.
    const jar = () => [screen.getByTestId('lp-fee-jar').querySelector('.stk-brim')!.getAttribute('data-t'), Math.round(parseFloat(screen.getByTestId('lp-fee-jar').querySelector<HTMLElement>('.stk-fees')!.style.height))];
    expect(jar()).toEqual(['0.5 SOL', 40]);
    rerender(tank(later));
    expect(jar()).toEqual(['0.5 SOL', 40]);
    expect(screen.getByTestId('lp-fee-drip').textContent).toMatch(/^\+0\.(19999\d+|2) SOL/);
  });
});
