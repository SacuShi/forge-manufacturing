import { formatBuildTime } from './format';
import type { BlueprintProfit, MarketItem } from '../types';

/** How your blueprint, skills and structure scale a row's material cost and build time (from the server). */
export interface YourFactors { material_factor: number; time_factor: number }

/** A blueprint list entry with your figures, on the same prices as its estimate. */
export function applyYourBpProfit(p: BlueprintProfit, f: YourFactors): BlueprintProfit {
  if (p.materialCost == null || !p.buildTime) return p;
  const revenue = p.profit + p.materialCost;
  const materialCost = p.materialCost * f.material_factor;
  const profit  = revenue - materialCost;
  const seconds = p.buildTime * f.time_factor;
  return {
    ...p,
    profit,
    materialCost,
    margin:     revenue > 0 ? (profit / revenue) * 100 : 0,
    iskPerHour: seconds > 0 ? profit / (seconds / 3600) : 0,
    buildTime:  seconds,
  };
}

/** The row with your figures: same sale price and material prices as the estimate, your quantities and time. */
export function applyYourFigures(item: MarketItem, f: YourFactors): MarketItem {
  if (item.matCost == null || !item.buildSeconds) return item;
  const revenue = item.profitPerRun + item.matCost;
  const profit  = revenue - item.matCost * f.material_factor;
  const seconds = item.buildSeconds * f.time_factor;
  return {
    ...item,
    profitPerRun:     profit,
    margin:           revenue > 0 ? (profit / revenue) * 100 : 0,
    iskPerHour:       seconds > 0 ? profit / (seconds / 3600) : 0,
    buildTime:        formatBuildTime(seconds),
    buildTimeMinutes: Math.round(seconds / 60),
    yourFigures:      true,
  };
}
