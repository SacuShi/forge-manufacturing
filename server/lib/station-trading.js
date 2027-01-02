'use strict';
// Station trading: one set of figures for the Station Trading tab, the ticker and the AI advisor.

/** One trader captures about 15% of a day's volume. */
const ABSORPTION = 0.15;

/** What one unit flipped station-side earns: the broker fee on both orders and sales tax on the sale. */
function flipFigures(sell, buy, { brokerFeeRate, transactionTaxRate }) {
  const brokerFeeBuy  = buy  * brokerFeeRate;
  const brokerFeeSell = sell * brokerFeeRate;
  const transTax      = sell * transactionTaxRate;
  const netProfit     = sell - buy - brokerFeeBuy - brokerFeeSell - transTax;
  return { netProfit, netMarginPct: (netProfit / sell) * 100, brokerFeeBuy, brokerFeeSell, transTax };
}

async function resolveTradingVolumeMap({ hubId, cfg, dbAll }) {
  const volumes = async (sql, params) => new Map((await dbAll(sql, params)).map(r => [r.type_id, r.avg_30d_volume]));
  const hubVolumes = () => volumes('SELECT type_id, avg_30d_volume FROM hub_history_prices WHERE region_id = ? AND avg_30d_volume > 0', [cfg.regionId]);

  // Player structure: no ESI history. FORGE's own Keepstar polling is the only source (no Jita stand-in).
  if (cfg.isStructure) {
    const volMap = await hubVolumes();
    return { volMap, hubVolumeEnriched: volMap.size > 0 };
  }
  const jita = await volumes('SELECT type_id, avg_30d_volume FROM item_history_prices WHERE avg_30d_volume > 0', []);
  if (hubId === 'jita') return { volMap: jita, hubVolumeEnriched: true };
  // Jita stands in only for items the hub has no volume of its own for.
  const own = await hubVolumes();
  return { volMap: new Map([...jita, ...own]), hubVolumeEnriched: own.size > 100 };
}

function scanTradingOpportunities({
  activeBook, nameMap, volMap, brokerFeeRate, transactionTaxRate,
  minMarginPct = 3, capISK = null, maxSellOrders = null, minVolume = 0, resultCap = 500,
}) {
  const allMatches = [];

  for (const [typeId, entry] of activeBook) {
    const { sell, buy, sellOrders, buyOrders, sellQtyTop, buyQtyTop } = entry;
    if (!sell || !buy || sell <= buy) continue;
    if (sell > buy * 1000) continue; // floor-price buy order (0.01 ISK placeholder) — no real market
    if (maxSellOrders !== null && sellOrders > maxSellOrders) continue;

    const figures = flipFigures(sell, buy, { brokerFeeRate, transactionTaxRate });
    if (figures.netMarginPct < minMarginPct) continue;
    if (capISK !== null && buy > capISK) continue;

    const avgDailyVol = volMap.get(typeId) ?? 0;
    if (avgDailyVol > 0 && avgDailyVol < minVolume) continue;

    const share = avgDailyVol * ABSORPTION;
    const iskPerDay = figures.netProfit * (capISK === null ? share : Math.min(share, Math.floor(capISK / buy)));
    allMatches.push({
      typeId,
      name: nameMap?.get(typeId) ?? `Type #${typeId}`,
      sell, buy, ...figures,
      sellOrders, buyOrders, sellQtyTop, buyQtyTop,
      avgDailyVol, sampleDays: 30, iskPerDay,
      sellDepth: [{ price: sell, qty: sellQtyTop }],
      buyDepth:  [{ price: buy,  qty: buyQtyTop  }],
    });
  }

  // Items with volume first, by ISK/day; the rest by margin.
  allMatches.sort((a, b) => {
    if (a.avgDailyVol === 0 && b.avgDailyVol > 0) return 1;
    if (a.avgDailyVol > 0 && b.avgDailyVol === 0) return -1;
    if (a.avgDailyVol > 0) return b.iskPerDay - a.iskPerDay;
    return b.netMarginPct - a.netMarginPct;
  });

  return { results: allMatches.slice(0, resultCap), totalMatched: allMatches.length };
}

/** The tab's own starting filters, so the ticker and the advisor list what the tab lists. */
const DEFAULT_FILTERS = { minMarginPct: 3, minVolume: 50 };

module.exports = { flipFigures, resolveTradingVolumeMap, scanTradingOpportunities, DEFAULT_FILTERS };
