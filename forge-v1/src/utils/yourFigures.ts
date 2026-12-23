import { formatBuildTime } from './format';
import type { BlueprintProfit, MarketItem } from '../types';

/**
 * How your blueprints (the product's AND the components you'd build), skills and structure scale a row (from the server):
 * material cost, total time (own run + components built, what ISK/hr uses) and the product's own run time alone.
 */
export interface YourFactors {
  material_factor: number; time_factor: number; build_time_factor?: number;
  /** Components your build ticks build here (the server lists each once, named) */
  built?: { type_id: number; name: string; units: number }[];
}

/** Names for the "your build choices" marker, or undefined when the row is all bought. */
export const builtNames = (f: YourFactors): string[] | undefined => (f.built?.length ? f.built.map((b) => b.name) : undefined);

/**
 * The hours behind a row's ISK/hr: the product's run plus every component you build. The estimate stores
 * only ISK/hr and the product's own time, so the total is read back as profit ÷ ISK/hr; own run time when that can't be.
 */
export function totalSeconds(profit: number, iskPerHour: number, ownSeconds: number): number {
  const s = iskPerHour !== 0 ? (profit / iskPerHour) * 3600 : 0;
  return Number.isFinite(s) && s > 0 ? s : ownSeconds;
}

/** A blueprint list entry with your figures, on the same prices as its estimate. */
export function applyYourBpProfit(p: BlueprintProfit, f: YourFactors): BlueprintProfit {
  if (p.materialCost == null || !p.buildTime) return p;
  const revenue = p.profit + p.materialCost;
  const materialCost = p.materialCost * f.material_factor;
  const profit  = revenue - materialCost;
  const totalYours = totalSeconds(p.profit, p.iskPerHour, p.buildTime) * f.time_factor;
  return {
    ...p,
    profit,
    materialCost,
    margin:     revenue > 0 ? (profit / revenue) * 100 : 0,
    iskPerHour: totalYours > 0 ? profit / (totalYours / 3600) : 0,
    buildTime:  p.buildTime * (f.build_time_factor ?? f.time_factor),
    builtComponents: builtNames(f),
  };
}

/** The row with your figures: same sale price and material prices as the estimate, your quantities and time. */
export function applyYourFigures(item: MarketItem, f: YourFactors): MarketItem {
  if (item.matCost == null || !item.buildSeconds) return item;
  const revenue = item.profitPerRun + item.matCost;
  const profit  = revenue - item.matCost * f.material_factor;
  const seconds = item.buildSeconds * (f.build_time_factor ?? f.time_factor);   // the product's own run, for the time column
  const totalYours = totalSeconds(item.profitPerRun, item.iskPerHour, item.buildSeconds) * f.time_factor;
  return {
    ...item,
    profitPerRun:     profit,
    margin:           revenue > 0 ? (profit / revenue) * 100 : 0,
    iskPerHour:       totalYours > 0 ? profit / (totalYours / 3600) : 0,
    buildTime:        formatBuildTime(seconds),
    buildTimeMinutes: Math.round(seconds / 60),
    yourFigures:      !!item.blueprintId,   // "Your BP": a blueprint you hold; build choices alone only change the figures
    builtComponents:  builtNames(f),
  };
}
