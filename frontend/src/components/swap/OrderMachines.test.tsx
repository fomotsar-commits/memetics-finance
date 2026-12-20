import { describe, expect, it, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { BasketGlasses, DcaDrip, LimitFloat, VwapWheel } from './OrderMachines';
import { SayIt } from './SayIt';
import { floatPlan, formWheel, glassesOf, rateText, wheelOf } from '../../lib/swapTank/machines';

afterEach(cleanup);

describe('a limit floats', () => {
  const draw = (market: number | null, limit: number | null, others: number[] = []) =>
    render(<LimitFloat plan={floatPlan(market, limit, others)} others={[]} pay="SOL" buy="BAYLA" market={market} limit={limit} />);

  it('above the market: it says how far the price must rise, with both tickers', () => {
    draw(0.2, 0.25);
    expect(screen.getByTestId('limit-float')).toHaveAttribute('data-side', 'above');
    expect(screen.getByText('Fills if 1 SOL reaches 0.25 BAYLA: 25.0% above now.')).toBeInTheDocument();
    expect(screen.getByRole('img')).toHaveAccessibleName(/The market: 1 SOL = 0.2 BAYLA\. Your price: 0.25 BAYLA\./);
  });

  it('under the market: it can fill at once', () => {
    draw(0.2, 0.18);
    expect(screen.getByText('Below the market now, so it can fill at once.')).toBeInTheDocument();
  });

  it('a market not read: hatched water, never a level', () => {
    draw(null, 0.25);
    expect(screen.getByTestId('limit-float')).toHaveAttribute('data-side', 'unread');
    expect(screen.getByText('market price not read')).toBeInTheDocument();
    expect(document.querySelector('.lfl-water')).toHaveAttribute('data-unread');
  });

  it('nothing typed and no open orders: nothing drawn', () => {
    draw(0.2, null);
    expect(screen.queryByTestId('limit-float')).toBeNull();
  });

  it('open orders on the pair are grey floats, counted in words', () => {
    render(<LimitFloat plan={floatPlan(0.2, null)} others={[0.6, 0.7]} pay="SOL" buy="BAYLA" market={0.2} limit={null} />);
    expect(document.querySelectorAll('.lfl-float[data-other]')).toHaveLength(2);
    expect(screen.getByText('Grey: your 2 open orders.')).toBeInTheDocument();
  });

  it('rates in a few figures', () => {
    expect(rateText(0.000012345)).toBe('0.00001235');
    expect(rateText(1284.4)).toBe('1,284');
    expect(rateText(Number.NaN)).toBe('–');
  });
});

describe('DCA drips', () => {
  it('the form: every drop in the tap, the glass empty, sized in words', () => {
    render(<DcaDrip plan={{ drops: 4, fallen: 0, left: 4 }} each="0.25 SOL" />);
    expect(document.querySelectorAll('.drip-tap > i')).toHaveLength(4);
    expect(screen.getByText('4 drops of 0.25 SOL')).toBeInTheDocument();
    expect((document.querySelector('.drip-glass > i') as HTMLElement).style.height).toBe('0%');
  });

  it('a running order: the glass holds the buys done', () => {
    render(<DcaDrip plan={{ drops: 4, fallen: 3, left: 1 }} compact running />);
    expect(screen.getByRole('img')).toHaveAccessibleName('3 of 4 buys done, 1 left.');
    expect((document.querySelector('.drip-glass > i') as HTMLElement).style.height).toBe('75%');
    expect(screen.getByTestId('dca-drip')).toHaveAttribute('data-running');
  });

  it('an order whose figures were not read: said, never drawn empty', () => {
    render(<DcaDrip plan={null} compact />);
    expect(screen.getByTestId('dca-drip')).toHaveAttribute('data-state', 'unread');
    expect(screen.getByText('buys not read')).toBeInTheDocument();
    expect(document.querySelector('.drip-glass')).toBeNull();
  });
});

describe('VWAP turns a wheel', () => {
  it('one paddle a slice, each in its state, turned by the slices filled', () => {
    render(<VwapWheel plan={wheelOf([{ state: 'filled' }, { state: 'sending' }, { state: 'missed' }, { state: 'waiting' }])} turning />);
    const states = [...document.querySelectorAll('.wheel-paddle')].map((p) => p.getAttribute('data-s'));
    expect(states).toEqual(['filled', 'sending', 'missed', 'waiting']);
    expect((document.querySelector('.wheel-turn') as SVGElement).style.getPropertyValue('--turn')).toBe('90deg');
    expect(screen.getByRole('img')).toHaveAccessibleName('A wheel of 4 slices: 1 filled, 1 sending, 1 missed, 1 waiting.');
  });

  it('the form: still, every paddle waiting', () => {
    render(<VwapWheel plan={formWheel(8)} />);
    expect(document.querySelectorAll('.wheel-paddle[data-s="waiting"]')).toHaveLength(8);
    expect(screen.getByTestId('vwap-wheel')).not.toHaveAttribute('data-turning');
  });
});

describe('Buy all fills its glasses', () => {
  it('each coin’s glass, named by its ticker and its state', () => {
    render(<BasketGlasses glasses={glassesOf([
      { key: 'bayla', symbol: 'BAYLA', status: { tone: 'ok' } },
      { key: 'soy', symbol: 'SOY', status: { tone: 'busy' } },
      { key: 'rizz', symbol: 'RIZZ' },
    ], [50, 50, 0], true)} />);
    expect(screen.getByTestId('island-basket-glass-bayla')).toHaveAttribute('data-s', 'bought');
    expect(screen.getByTestId('island-basket-glass-soy')).toHaveAttribute('data-s', 'pouring');
    expect(screen.getByTestId('island-basket-glass-rizz')).toHaveAttribute('data-s', 'out');
    expect(screen.getByLabelText('RIZZ: not in this order')).toBeInTheDocument();
    expect(screen.getByText('BAYLA')).toBeInTheDocument();
  });
});

describe('SayIt', () => {
  const COINS = [{ mint: 'S', symbol: 'SOL' }, { mint: 'B', symbol: 'BAYLA' }];

  it('Enter fills and goes no further: a form around it is never submitted', () => {
    let submitted = 0;
    const filled: string[] = [];
    render(
      <form onSubmit={(e) => { e.preventDefault(); submitted++; }}>
        <SayIt coins={COINS} onFill={(r) => { filled.push(`${r.pay?.symbol}>${r.buy?.symbol}`); return 'Filled.'; }} />
        <button type="submit">Send</button>
      </form>,
    );
    const box = screen.getByLabelText('Say the trade in words');
    fireEvent.change(box, { target: { value: 'buy 0.2 sol of bayla' } });
    const enter = fireEvent.keyDown(box, { key: 'Enter' });
    expect(enter).toBe(false);
    expect(filled).toEqual(['SOL>BAYLA']);
    expect(submitted).toBe(0);
    expect(screen.getByTestId('say-it-said')).toHaveTextContent('Filled.');
  });

  it('a refusal is said in amber, and typing again clears it', () => {
    render(<SayIt coins={COINS} onFill={() => 'x'} />);
    const box = screen.getByLabelText('Say the trade in words');
    fireEvent.change(box, { target: { value: 'buy 1 sol of wif' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fill' }));
    expect(screen.getByTestId('say-it-said')).toHaveAttribute('data-tone', 'warn');
    fireEvent.change(box, { target: { value: 'buy 1 sol of bayla' } });
    expect(screen.getByTestId('say-it-said')).toHaveTextContent('');
  });

  it('off while a trade is on its way', () => {
    render(<SayIt coins={COINS} onFill={() => 'x'} disabled />);
    expect(screen.getByLabelText('Say the trade in words')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Fill' })).toBeDisabled();
  });
});
