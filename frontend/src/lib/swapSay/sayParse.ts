// "Say it, it fills" (owner's pick 40, 2026-12-16): a line such as "buy 0.2 sol of bayla" sets the
// swap form's coins and amount. Fixed rules, no AI and no request: the line never leaves the page.
//
// IT ONLY FILLS. What it returns is applied to the form's own fields; the review and the held
// button still decide, and nothing here can send. A line it is not sure of is refused with a
// plain reason, never guessed at: a coin is one the site already lists (by its ticker, and only
// when exactly one listed coin has that ticker), and a number with a comma is refused, since
// "1,000" and "0,2" mean different things in different countries.

/** A coin the line may name: the site's own list, never a coin pasted in by someone else. */
export interface SayCoin {
  mint: string;
  symbol: string;
}

export type SayResult =
  | {
      kind: 'fill';
      /** The coin paid. Null: leave the form's. */
      pay: SayCoin | null;
      /** The coin bought. Null: leave the form's. */
      buy: SayCoin | null;
      /** The amount paid, as typed into the form ("0.2"). Null: leave the amount alone. */
      amount: string | null;
      /** `amount` is in dollars. */
      usd: boolean;
      /** Pay the whole balance ("sell all bayla"). */
      all: boolean;
      /** Said when the amount named was of the coin bought: the form takes what you pay. */
      note: string | null;
    }
  | { kind: 'refuse'; why: string };

export const SAY_MAX_CHARS = 80;
export const SAY_EXAMPLE = 'buy 0.2 sol of bayla';

const VERBS: Record<string, 'buy' | 'sell' | 'swap'> = {
  buy: 'buy', get: 'buy', ape: 'buy',
  sell: 'sell', dump: 'sell',
  swap: 'swap', trade: 'swap', convert: 'swap', exchange: 'swap', turn: 'swap',
};
type Conn = 'of' | 'into' | 'to' | 'for' | 'with' | 'from';
const CONNS: Record<string, Conn> = {
  of: 'of', worth: 'of', in: 'into', into: 'into', to: 'to', for: 'for', with: 'with', using: 'with', from: 'from',
};
/** Words that say nothing about the trade. */
const FILLER = new Set(['some', 'me', 'a', 'an', 'the', 'my', 'please', 'pls', 'now', 'coin', 'coins', 'token', 'tokens', 'and', 's']);
const ALL = new Set(['all', 'max', 'everything']);
const DOLLAR_WORDS = new Set(['dollars', 'dollar', 'usd', 'bucks']);
/** Other names for a listed coin. */
const ALIASES: Record<string, string> = { solana: 'sol' };

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

type Item = { amount: string | null; usd: boolean; all: boolean; coin: SayCoin | null };

/** "0.2", ".5", "20", "1k", "2.5m": a plain amount as the form takes it, or null. */
function amountOf(w: string): string | null {
  // One way only to read a run of digits (the dot is required before the second run), so no backtracking.
  const m = /^(\d+(?:\.\d*)?|\.\d+)([km]?)$/.exec(w);
  if (!m) return null;
  const n = Number(m[1]) * (m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : 1);
  if (!Number.isFinite(n) || n <= 0) return null;
  // Back to the form's shape: as typed, with "0" before a bare dot and no dot left hanging.
  if (m[2]) return String(n);
  const s = m[1]!.replace(/\.$/, '');
  return s.startsWith('.') ? `0${s}` : s;
}

export function parseSay<C extends SayCoin>(text: string, coins: readonly C[]): SayResult {
  const raw = text.trim().slice(0, SAY_MAX_CHARS);
  if (!raw) return { kind: 'refuse', why: `Try: ${SAY_EXAMPLE}` };
  if (/\d,\d/.test(raw)) return { kind: 'refuse', why: 'Write the number without a comma, like 1000 or 0.2.' };

  const words = raw
    .toLowerCase()
    .replace(/→|->|=>/g, ' to ')
    // "0.2sol" → "0.2 sol"; "$20" stays whole; "1k" stays whole.
    .replace(/(\d)([a-jl-z][a-z])/g, '$1 $2')
    .replace(/[^a-z0-9.$\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const bySymbol = new Map<string, C[]>();
  for (const c of coins) {
    const k = squash(c.symbol);
    if (!k) continue;
    const list = bySymbol.get(k) ?? [];
    if (!list.some((x) => x.mint === c.mint)) list.push(c);
    bySymbol.set(k, list);
  }
  // A coin by one word, or by two ("big brain"). Undefined: not a coin's name; a string: the refusal.
  const coinAt = (i: number): { coin: C; used: number } | string | undefined => {
    for (const used of [2, 1]) {
      if (i + used > words.length) continue;
      const k0 = squash(words.slice(i, i + used).join(''));
      const k = Object.hasOwn(ALIASES, k0) ? ALIASES[k0]! : k0.replace(/^\$/, '');
      const hit = bySymbol.get(k);
      if (!hit) continue;
      if (hit.length > 1) return `Two coins here are called ${hit[0]!.symbol}. Pick it in the list.`;
      return { coin: hit[0]!, used };
    }
    return undefined;
  };

  // What comes before the verb ("i want to") says nothing about the trade.
  const vAt = words.findIndex((w) => Object.hasOwn(VERBS, w));
  const verb = vAt >= 0 ? VERBS[words[vAt]!]! : 'swap';
  const start = vAt >= 0 ? vAt + 1 : 0;

  const items: Item[] = [];
  const conns: Conn[] = [];
  let cur: Item = { amount: null, usd: false, all: false, coin: null };
  const close = () => {
    if (cur.amount !== null || cur.all || cur.coin) items.push(cur);
    cur = { amount: null, usd: false, all: false, coin: null };
  };
  // A connector straight after another says the same thing once ("worth of", "in to").
  let afterConn = false;
  for (let i = start; i < words.length; i++) {
    const w = words[i]!;
    if (FILLER.has(w)) continue;
    if (Object.hasOwn(CONNS, w)) {
      // "$20 of soy", "1000 worth of bayla": an amount with no coin yet takes the coin after "of".
      if (CONNS[w] === 'of' && cur.amount !== null && !cur.coin) {
        afterConn = true;
        continue;
      }
      if (!afterConn) {
        close();
        conns.push(CONNS[w]!);
      }
      afterConn = true;
      continue;
    }
    afterConn = false;
    if (ALL.has(w)) { cur.all = true; continue; }
    if (DOLLAR_WORDS.has(w) && cur.amount !== null && !cur.coin) { cur.usd = true; continue; }
    const usdAmount = w.startsWith('$') ? amountOf(w.slice(1)) : null;
    const amt = usdAmount ?? amountOf(w);
    if (amt !== null) {
      // A second amount before a coin ("$20 0.2 sol"): which one was meant is not known.
      if (cur.amount !== null || cur.all) {
        if (!cur.coin) return { kind: 'refuse', why: 'One amount at a time.' };
        close();
      }
      cur.amount = amt;
      cur.usd = usdAmount !== null;
      continue;
    }
    const c = coinAt(i);
    if (typeof c === 'string') return { kind: 'refuse', why: c };
    if (c) {
      if (cur.coin) close();
      cur.coin = c.coin;
      i += c.used - 1;
      continue;
    }
    if (Object.hasOwn(VERBS, w)) continue;
    return { kind: 'refuse', why: `“${w.slice(0, 20)}” is not a coin listed here. Pick it in the list.` };
  }
  close();

  if (items.length === 0) return { kind: 'refuse', why: `Try: ${SAY_EXAMPLE}` };
  if (items.length > 2) return { kind: 'refuse', why: `One trade at a time. Try: ${SAY_EXAMPLE}` };
  const [a, b] = items as [Item, Item | undefined];
  const conn = conns[conns.length - 1];
  if (b?.usd || b?.all || (b && b.amount !== null && !b.coin)) {
    // "buy bayla with $20", "buy bayla with 0.2 sol": the amount is on the second item.
    if (!(verb === 'buy' && (conn === 'with' || conn === 'for'))) return { kind: 'refuse', why: `Try: ${SAY_EXAMPLE}` };
  }

  let pay: Item | null = null;
  let buy: Item | null = null;
  if (verb === 'buy') {
    if (!b) buy = a;
    else if (conn === 'with' || conn === 'for') [buy, pay] = [a, b];
    else if (conn === 'of' || conn === 'into' || conn === 'to') [pay, buy] = [a, b];
    else return { kind: 'refuse', why: `Try: ${SAY_EXAMPLE}` };
  } else if (verb === 'sell') {
    if (!b) pay = a;
    else if (conn === 'for' || conn === 'to' || conn === 'into') [pay, buy] = [a, b];
    else return { kind: 'refuse', why: 'Try: sell 1000 bayla for sol' };
  } else {
    if (!b) return { kind: 'refuse', why: 'Say what to swap it to: 0.2 sol to bayla' };
    if (conn === 'to' || conn === 'for' || conn === 'into') [pay, buy] = [a, b];
    else return { kind: 'refuse', why: 'Try: swap 0.2 sol to bayla' };
  }

  if (buy && !buy.coin) return { kind: 'refuse', why: 'Say which coin to buy.' };
  if (pay && !pay.coin && !pay.usd) return { kind: 'refuse', why: 'Say which coin to pay with.' };
  if (pay?.coin && buy?.coin && pay.coin.mint === buy.coin.mint) return { kind: 'refuse', why: 'Pick two different coins.' };

  // An amount of the coin bought: the form is filled with what is paid, so it is left for the person to type.
  const amountOnBuy = buy !== null && (buy.amount !== null || buy.all) && !buy.usd;
  return {
    kind: 'fill',
    pay: pay?.coin ?? null,
    buy: buy?.coin ?? null,
    amount: pay?.all ? null : pay?.amount ?? (buy?.usd ? buy.amount : null),
    usd: pay?.usd ?? buy?.usd ?? false,
    all: pay?.all ?? false,
    note: amountOnBuy ? 'The form takes what you pay. Type that amount.' : null,
  };
}
