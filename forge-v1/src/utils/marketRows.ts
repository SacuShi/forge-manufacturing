import type { TopProfitableResponse, MarketItem, ItemDetail, EsiBlueprint } from '../types';
import { formatBuildTime } from './format';
import { betterBlueprint } from './blueprintChoice';

/**
 * Maps raw precomputed results to MarketItem display rows.
 *
 * v1.19.0 — SINGLE BASELINE: profit/margin/ISK-hr are the RAW precomputed
 * estimate straight from the server (gross spread, unresearched BP, before
 * your fees/haul) — identical to what the AI quotes (get_precomputed) and
 * what's stored in the DB. No client-side fee/ME recalculation happens here
 * any more; the per-character, all-in net figure is "True Profit" in the
 * RightSidebar info panel, a deliberately separate, clearly-labelled number
 * computed server-side by /api/true-cost. (An earlier version of this
 * function re-derived a hybrid client-side estimate — removed because it
 * matched neither the raw estimate nor True Profit, which is exactly what
 * made figures disagree across the page. See git history if reintroducing
 * client-side fee math is ever considered.)
 */
export function mapToMarketItems(
  results: TopProfitableResponse['results'],
  esiBlueprints: EsiBlueprint[],
  canBuildNowMap: Map<number, boolean>,
  rankOffset = 0
): MarketItem[] {
  // Map blueprint type_id → owned status (BPO wins over BPC), and the copy whose ME/TE the row uses
  const bpMap = new Map<number, 'BPO' | 'BPC'>();
  const best  = new Map<number, EsiBlueprint>();
  esiBlueprints.forEach((bp) => {
    const isBpo = bp.runs === -1;
    if (isBpo || !bpMap.has(bp.type_id)) {
      bpMap.set(bp.type_id, isBpo ? 'BPO' : 'BPC');
    }
    if (betterBlueprint(bp, best.get(bp.type_id))) best.set(bp.type_id, bp);
  });

  return results.map((item, index) => {
    const owned = bpMap.get(item.blueprint_id) ?? '—';

    const yours = best.get(item.blueprint_id);

    // v1.19.0 — SINGLE BASELINE: the table shows the RAW precomputed estimate
    // (gross spread, unresearched BP, before your fees/haul). This is identical to
    // what the AI quotes (get_precomputed) and what's stored in the DB. The
    // per-character, all-in net is "True Profit" in the info panel — a deliberately
    // separate, clearly-labelled figure. We no longer re-derive a hybrid here (the
    // old fee math matched neither the estimate nor True Profit, which is exactly
    // what made figures disagree across the page).
    const profitPerRun = item.profit;
    const margin       = item.profit_margin;
    const iskPerHour   = item.isk_per_hour;

    return {
      rank:             rankOffset + index + 1,
      typeId:           item.product_id,
      name:             item.product_name,
      category:         '',
      profitPerRun,
      margin,
      iskPerHour,
      buildTime:        formatBuildTime(item.build_time ?? 0),
      buildTimeMinutes: Math.round((item.build_time ?? 0) / 60),
      owned,
      blueprintId:      yours?.type_id,
      listBlueprintId:  item.blueprint_id,
      matCost:          item.material_cost,
      buildSeconds:     item.build_time ?? 0,
      bpMe:             yours?.material_efficiency,
      bpTe:             yours?.time_efficiency,
      // v1.33.1 — "can build" now means owned blueprint AND owned materials/ISK cover it
      // (not just blueprint ownership). Unknown (map not yet loaded) = not buildable yet.
      canBuild:         owned !== '—' && (canBuildNowMap.get(item.blueprint_id) ?? false),
      priceSource:      item.price_source ?? null,
      avg30dPrice:      item.avg_30d_price ?? null,
      avgDailyVolume:   item.avg_daily_volume ?? null,
      volumeSource:     item.volume_source ?? null,
      liquidityRisk:    item.liquidity_risk ?? null,
      haulCostPerUnit:  item.haul_cost_per_unit ?? 0,
      haulIskPerM3:     item.haul_isk_per_m3    ?? 0,
      haulVolumeM3:     item.haul_volume_m3      ?? 0,
    } as MarketItem;
  });
}

export function toItemDetail(
  item: TopProfitableResponse['results'][number],
  owned: MarketItem['owned']
): ItemDetail {
  return {
    typeId:       item.product_id,
    name:         item.product_name,
    category:     '',
    owned,
    profitPerRun: item.profit,
    margin:       item.profit_margin,
    iskPerHour:   item.isk_per_hour,
    buildTime:    formatBuildTime(item.build_time ?? 0),
    sellPrice:    item.sell_price,
    matCost:      item.material_cost,
    materials:    [],
  };
}
