import type { CorpBlueprint, EsiBlueprint } from '../types';

type Copy = Pick<EsiBlueprint, 'runs' | 'material_efficiency' | 'time_efficiency'>;

/** Which of two copies of a blueprint to calculate with: an original first, then the better researched one. */
export function betterBlueprint(a: Copy, b: Copy | null | undefined): boolean {
  if (!b) return true;
  const aOriginal = a.runs === -1;
  if (aOriginal !== (b.runs === -1)) return aOriginal;
  if (a.material_efficiency !== b.material_efficiency) return a.material_efficiency > b.material_efficiency;
  return a.time_efficiency > b.time_efficiency;
}

/** Sort order putting the copy to calculate with first. */
export function bestFirst(a: Copy, b: Copy): number {
  return betterBlueprint(a, b) ? (betterBlueprint(b, a) ? 0 : -1) : 1;
}

export const corpCopy = (c: CorpBlueprint): Copy => ({
  runs: c.bp_type === 'BPO' ? -1 : c.runs, material_efficiency: c.me, time_efficiency: c.te,
});

/** The highest material efficiency held of each blueprint. */
export function bestMeByType(copies: readonly EsiBlueprint[]): Record<number, number> {
  const best: Record<number, number> = {};
  for (const c of copies) best[c.type_id] = Math.max(best[c.type_id] ?? 0, c.material_efficiency);
  return best;
}
