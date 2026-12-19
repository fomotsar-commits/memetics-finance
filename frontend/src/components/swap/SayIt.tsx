// "Say it, it fills" (owner's pick 40, 2026-12-16): type the trade in words and the swap form fills
// itself (lib/swapSay/sayParse.ts). It only fills: it has no send button, Enter fills and nothing
// more, and the review and the held button still decide. The line never leaves the page.

import { useState } from 'react';
import { SAY_MAX_CHARS, parseSay, type SayCoin, type SayResult } from '../../lib/swapSay/sayParse';

export type SayFill<C extends SayCoin> = Extract<SayResult, { kind: 'fill' }> & { pay: C | null; buy: C | null };

export function SayIt<C extends SayCoin>({ coins, onFill, disabled }: {
  /** The coins it may name: the site's own list, by mint. */
  coins: readonly C[];
  /** Puts the result on the form. Returns what the form now holds, in a few words. */
  onFill: (r: SayFill<C>) => string;
  disabled?: boolean;
}) {
  const [text, setText] = useState('');
  const [said, setSaid] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);

  const fill = () => {
    const r = parseSay(text, coins);
    if (r.kind === 'refuse') {
      setSaid({ tone: 'warn', text: r.why });
      return;
    }
    const holds = onFill(r as SayFill<C>);
    setSaid({ tone: 'ok', text: [holds, r.note ?? (r.all ? 'Press MAX for all of it.' : null)].filter(Boolean).join(' ') });
  };

  return (
    <div className="sayit" data-testid="say-it">
      <div className="sayit-row">
        <label htmlFor="say-it-input" className="sr-only">Say the trade in words</label>
        <input
          id="say-it-input"
          type="text"
          enterKeyHint="done"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={SAY_MAX_CHARS}
          placeholder="Say: buy 1 sol of bayla"
          value={text}
          disabled={disabled}
          onChange={(e) => {
            setText(e.target.value);
            if (said) setSaid(null);
          }}
          onKeyDown={(e) => {
            // Enter fills, and goes no further: it never reaches a form's submit.
            if (e.key === 'Enter') {
              e.preventDefault();
              e.stopPropagation();
              if (text.trim()) fill();
            }
          }}
          className="sayit-input"
        />
        <button type="button" className="sayit-go" disabled={disabled || !text.trim()} onClick={fill}>
          Fill
        </button>
      </div>
      <p className="sayit-said" data-tone={said?.tone} role="status" aria-live="polite" data-testid="say-it-said">
        {said?.text ?? ''}
      </p>
    </div>
  );
}
