// Shared wording for the list figures (Market Opportunities, blueprint lists): they are the item panel's own.
export const TRUE_HINT =
  'True Profit (net) — one run after materials, job fees, broker fee, sales tax, invention and freight, with your ' +
  'blueprint (ME 0 if you own none), skills, structure, rigs and the implants and decryptor picked on the item panel. ' +
  '… = still being worked out; — = a price is missing.';

/** What a list shows in place of a figure it does not have yet, or cannot claim; null = show the figure. */
export const figureGap = (state: 'pending' | 'unpriced' | 'net' | undefined): string | null =>
  state === 'pending' ? '…' : state === 'unpriced' ? '—' : null;
