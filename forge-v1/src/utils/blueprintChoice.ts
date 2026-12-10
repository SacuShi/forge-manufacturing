import type { EsiBlueprint } from '../types';

/** Which of two copies of a blueprint to calculate with: an original first, then the better researched one. */
export function betterBlueprint(a: EsiBlueprint, b: EsiBlueprint | null | undefined): boolean {
  if (!b) return true;
  const aOriginal = a.runs === -1;
  if (aOriginal !== (b.runs === -1)) return aOriginal;
  if (a.material_efficiency !== b.material_efficiency) return a.material_efficiency > b.material_efficiency;
  return a.time_efficiency > b.time_efficiency;
}
