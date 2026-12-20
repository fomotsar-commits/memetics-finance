import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { VenueProgramCard } from './VenueProgramCard';

// The heading is true of the program on Solana and of the source: Raydium's with our
// authority constants. It once said "with one addition" and left the changed keys out; the
// fork now adds an instruction, a check, fee limits, a swap guard and the keeper's fee
// exemption, and the small print names each.
describe('"The program" card', () => {
  it('heads with the keys the fork changed, and names each addition in the small print', () => {
    render(<VenueProgramCard />);
    const card = screen.getByRole('region', { name: 'The program' });
    expect(within(card).getByRole('heading', { level: 2 })).toHaveTextContent(/^Raydium’s CPMM, with our keys$/);
    expect(card).not.toHaveTextContent(/one addition/);
    // The small print names the whole difference: the added instruction, the added check, the
    // fee limits, the swap guard and the keeper's fee exemption.
    expect(card).toHaveTextContent(/four authority constants, the program’s own name and contact text, comments, one added instruction, one added check, fee limits, a swap guard and a fee exemption for a fee tier’s keeper\./);
    // What the guard does and who it refuses.
    expect(card).toHaveTextContent(/While it is on, a pool there takes a swap only when a wallet sends it directly\. A swap that another program makes is refused/);
    expect(card).toHaveTextContent(/of its own\. Adding and removing liquidity are not guarded\./);
    // What a keeper would be spared, and what the vault has set today: guard off, no keeper.
    expect(card).toHaveTextContent(
      /The keeper is one wallet our vault names for a fee tier\. It pays no trade fee and no creator fee on its own swaps, so those swaps pay nothing to the pool’s liquidity providers, the venue or the island\./,
    );
    expect(card).toHaveTextContent('Read on chain 2026-12-20: on both fee tiers open today the guard is off and no keeper is named, so every swap pays the fees, the venue’s own price robot’s too.');
    expect(card).not.toHaveTextContent('9WAugU3g3YECwuEuoPy3NEH5Co475fHATGdjr2dy2Fcz');
    // No longer "outside three": the reviewed list of differing files is longer than that.
    expect(card).not.toHaveTextContent(/outside three/);
  });
});
