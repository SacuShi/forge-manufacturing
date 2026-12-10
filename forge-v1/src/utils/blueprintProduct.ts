import type { EsiBlueprint } from '../types';

export type BpMetadata = Record<number, { productTypeId: number | null }>;

/** "X Blueprint" / "X Reaction Formula" → "X". */
export const blueprintBaseName = (name: string): string => name.replace(/ (Blueprint|Reaction Formula)$/i, '');

/**
 * What each blueprint makes: the server's answer, else the item with the same name (for blueprints it doesn't list).
 */
export function blueprintProducts(
  blueprints: readonly EsiBlueprint[], metadata: BpMetadata, itemNames: ReadonlyMap<number, string>,
): Map<number, number> {
  const byName = new Map<string, number>();
  itemNames.forEach((name, id) => byName.set(name.toLowerCase(), id));
  const products = new Map<number, number>();
  for (const { type_id } of blueprints) {
    const name = itemNames.get(type_id);
    const base = name && blueprintBaseName(name);
    const product = metadata[type_id]?.productTypeId
      ?? (base && base !== name ? byName.get(base.toLowerCase()) : undefined);
    if (product) products.set(type_id, product);
  }
  return products;
}
