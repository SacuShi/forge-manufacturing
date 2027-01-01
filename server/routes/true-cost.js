'use strict';
// True Profit: the full cost of building a product (materials at the chosen hub, job fees, invention, hauling, sales tax)
// against what it sells for there.

const express = require('express');
const logger = require('../lib/logger');
const security = require('../forge-security');
const HP = require('../lib/hub-price');
const IM = require('../lib/industry-math'); // shared manufacturing mechanics (rigs, ME, EIV, job cost, time)
const { dbAll, dbGet } = require('../lib/db');
const { clientErrMsg } = require('../lib/http-errors');
const { VALID_REGIONS } = require('../lib/hubs');
const { fetchAdjustedPrices, fetchActivityCostIndices } = require('../lib/esi-industry-data');
const { getCharacterSession, hubFeeRates, INDUSTRY_IMPLANTS } = require('../lib/character-session');
const { HAUL_PROVIDERS, calcHaulLegs } = require('../lib/haul');
const { DECRYPTORS, calcInventionCost } = require('../lib/invention');
const market = require('../lib/market-cache');
const {
  regionPriceCache, setRegionPriceCache, getHubPrices, getRawHubPrices, getRawJitaPrices, fetchRegionPrices, kickRegionWarm, regionWarmingSet,
  blueprintMaterialsCache,
} = market;

const { nonBuiltSource } = require('../lib/item-origin');
const { loadReactionSetup } = require('../lib/reaction-setup');
const { listChainContext, recipeBook, blueprintFacts, componentTimeFor, componentMatMultFor, chainFactors } = require('../lib/list-figures');
const { expandBuilds, ownedBuildSet, parseBuildIds, spendableStock } = require('../lib/build-chain');
const { chainNode, pricesReady } = require('../lib/chain-figures');
const { bestByBlueprint } = require('../lib/ai-my-blueprints');
const { getCached } = require('../lib/cache');

const router = express.Router();

/**
 * The True Profit calculation for one product. Returns { status, body }, plus `own`: the multipliers for the blueprint
 * exactly as sent (a T2 copy you hold keeps its real ME/TE; `body` assumes a freshly invented one).
 */
/** The panel's figures for a list, only when the product and every material have a price; null = claim nothing. */
function listFigures(body) {
  const priced = body.prices_warm && body.sell_price_scope && body.material_sourcing?.lines?.every((l) => l.cost > 0);
  return priced ? {
    profit: body.true_profit, margin: body.true_margin,
    isk_per_hour: body.time.isk_per_hour, total_seconds: body.time.total_seconds,
  } : null;
}

async function trueCost(characterId, input) {
    const {
      product_id,
      me: meRaw      = 0,
      te: teRaw      = 0,
      runs: runsRaw  = 1,
      regionId       = 10000002,  // sell hub (backward-compat param name)
      materialRegionId = regionId, // source hub — where materials are purchased
      // Implant set for the ISK/hr calc: the type_ids picked on the item panel ([] = none). Left out = what the
      // pilot has plugged in.
      implants: selectedImplants,
      // v1.35.0 — invention decryptor + manual probability bonus
      decryptor_type        = 'none',
      // The components the pilot ticked "I build this" on (type ids). Everything else is bought. Only those whose blueprint
      // the pilot holds can be built; the rest are ignored (and reported back).
      build_ids: buildIds = [],
    } = input;

    // Numeric inputs are clamped once, here, so materials, EIV, job cost, revenue and build time all
    // use the SAME job size (a fractional/zero/negative `runs` used to scale only some of them).
    const runs = Math.min(1_000_000, Math.max(1, Math.floor(Number(runsRaw)) || 1));
    const me   = Math.max(-100, Math.min(100, Number(meRaw) || 0));
    const te   = Math.max(-100, Math.min(100, Number(teRaw) || 0));

    // Validate both hub IDs against the known whitelist
    const sellRegionId = VALID_REGIONS.includes(parseInt(regionId))
      ? parseInt(regionId) : 10000002;
    const matRegionId  = VALID_REGIONS.includes(parseInt(materialRegionId))
      ? parseInt(materialRegionId) : sellRegionId;

    if (!product_id) return { status: 400, body: { error: 'product_id required' } };

    // ── Session: skills + standings ────────────────────────────────────────
    const { skillMap, standings, skillsSource, skillsUpdatedAt } = getCharacterSession(characterId);
    const implants = Array.isArray(selectedImplants) ? selectedImplants : getCharacterSession(characterId).implants;

    // ── Industry settings (system, structure, rigs, facility tax) ──────────
    const settings = await dbGet(
      'SELECT * FROM character_industry_settings WHERE character_id = ?',
      [characterId]
    );
    const rigIds            = JSON.parse(settings?.rig_ids || '[]');
    const facilityTaxDecimal = IM.effectiveFacilityTax(settings); // 0.25% at NPC stations, owner's rate (≤10%) in structures
    const targetSystemId     = settings?.system_id || 30000142; // default: Jita IV

    // ── Blueprint materials from DB ────────────────────────────────────────
    const blueprint = await dbGet(
      'SELECT blueprint_id, product_quantity, build_time, COALESCE(activity_id, 1) AS activity_id FROM blueprints WHERE product_id = ?',
      [product_id]
    );
    if (!blueprint) {
      // Say where a raw material comes from instead (CCP group ids, checked against ESI /universe/groups/)
      const item = await dbGet('SELECT group_id, pi_tier, category_name FROM items WHERE type_id = ?', [product_id]);
      const source = nonBuiltSource(item);
      return { status: 404, body: { error: `No blueprint found for product ${product_id}${source ? ` (source: ${source})` : ''}`, source } };
    }
    // Reaction formulas (activity 9) run in refineries, not engineering complexes: the structure's
    // material/cost/time bonuses and the Industry skill don't apply; the pilot's refinery + reactor rigs do (below).
    const isReaction = blueprint.activity_id === 9;
    const materials = blueprintMaterialsCache.get(blueprint.blueprint_id) || [];

    // ── T2 check (early — needed to select correct ME/TE base before EIV calc) ──
    // Invented T2 BPCs always start at ME 2, TE 4 in EVE regardless of T1 BPO research (EVE University "Invention":
    // "the result will have exactly ME 2% and TE 4%"). The decryptor adds to these; the client-sent me/te is irrelevant.
    const invParent = await dbGet(
      'SELECT t1_blueprint_id, probability, output_runs FROM blueprint_invention WHERE t2_blueprint_id = ?',
      [blueprint.blueprint_id]
    );
    const decr = DECRYPTORS[decryptor_type] || DECRYPTORS.none;
    const baseME = invParent ? IM.T2_BPC_BASE_ME + decr.me : me;
    const baseTE = invParent ? IM.T2_BPC_BASE_TE + decr.te : te;

    // ── Build modifiers: blueprint ME × structure × the rigs that cover THIS product ──
    // Shared mechanics in lib/industry-math.js (values from CCP's dogma data). Each rig's bonus is
    // its own attribute × the system-security multiplier, applies only to the product families
    // its description lists, and every factor multiplies (no additive summing).
    const productRow = await dbGet('SELECT group_id FROM items WHERE type_id = ?', [product_id]);
    // Reactions run in a refinery (Athanor/Tatara + reactor rigs): their own saved setup, shared with the Queue Planner
    // (lib/reaction-setup.js). Nothing saved = no refinery bonuses, only the Reactions skill, mfg system/tax as before.
    const rx         = isReaction ? await loadReactionSetup(settings) : null;
    const useRx      = !!rx?.configured;
    // Components you build use the manufacturing setup for manufactured parts and the refinery setup for reactions.
    const rxFull     = rx || await loadReactionSetup(settings);
    const shownSystemId = useRx ? rx.systemId : (settings?.system_id || null);
    const sysRow     = shownSystemId
      ? await dbGet('SELECT security_status FROM sde_systems WHERE system_id = ?', [shownSystemId])
      : null;
    const setup      = rx ? rx.setup : IM.describeSetup({
      structureTypeId: settings?.structure_type_id || null,
      rigIds,
      systemSecurity:  sysRow ? sysRow.security_status : null,
    });
    const mods       = isReaction
      ? IM.reactionModifiers(setup, productRow?.group_id, skillMap)
      : IM.modifiersForProduct(setup, productRow?.group_id);
    // A reaction's manufactured inputs are still built in your manufacturing structure, with its rigs.
    const mfgSysRow  = isReaction && settings?.system_id
      ? await dbGet('SELECT security_status FROM sde_systems WHERE system_id = ?', [settings.system_id])
      : null;
    const componentSetups = {
      mfg: isReaction ? IM.describeSetup({
        structureTypeId: settings?.structure_type_id || null, rigIds,
        systemSecurity:  mfgSysRow ? mfgSysRow.security_status : null,
      }) : setup,
      reaction: rxFull.setup,
    };
    const bpMeMult   = IM.blueprintMeMult(baseME);
    const meFactor   = bpMeMult * mods.matMult;          // total material multiplier for this job
    const effectiveME = (1 - meFactor) * 100;            // combined % reduction (display)
    const structureMeBonus = setup.structure ? (1 - setup.structure.matMult) * 100 : 0;
    const rigMeBonus = mods.appliedRigs.reduce((sum, r) => sum + r.usedMatPct, 0);

    // ── Adjusted prices + cost indices (ESI, cached) ──────────────────────
    // These calls return instantly when cache is warm; first call ~2–5 s each.
    const [adjustedPrices, activityIndices] = await Promise.race([
      Promise.all([fetchAdjustedPrices(), fetchActivityCostIndices()]),
      new Promise((_, reject) => setTimeout(() => reject(new Error('ESI price fetch timeout')), 60000)),
    ]);

    // ── EIV: CCP's job-fee base is the BASE (ME 0) quantity × adjusted price, not the
    // ME-reduced quantity (EVE University "Manufacturing" → Total job cost).
    const eiv = IM.estimatedItemValue(materials, runs, adjustedPrices);

    // ── Manufacturing job cost = EIV × (SCI × structure cost bonus + facility tax + SCC) ──
    // Reactions are charged on the system's REACTION index, not the manufacturing one.
    const sci            = IM.costIndexFor(activityIndices, isReaction ? 'reaction' : 'manufacturing', useRx ? rx.systemId : targetSystemId);
    const jc             = IM.jobCost({ eiv, sci, costMult: mods.costMult, facilityTaxDecimal: useRx ? rx.facilityTaxDecimal : facilityTaxDecimal, activity: isReaction ? 'reaction' : 'manufacturing' });
    const systemJobCost  = jc.system;
    const sccSurcharge   = jc.scc;
    const facilityTaxCost = jc.facility;
    let componentFees    = 0;      // install fees of the component jobs the pilot builds (added below)
    let totalJobCost     = jc.total;

    // ── Prices: LIVE, and the SAME live source the materials/shortfall list uses ──
    // v1.19.2 — the per-item panel is the decision moment, so it uses CURRENT market
    // prices (regionPriceCache, sell-sourced) for both material cost and sell price —
    // identical to the materials list and the "to buy" shortfall, so the whole panel
    // agrees with itself and reflects the market right now.
    //   • Source hub (matRegionId)  — where the player buys raw materials
    //   • Sell hub   (sellRegionId) — where the finished goods are listed
    // The Market Opportunities table / AI deliberately use the (6-hourly) precompute
    // "Est." baseline for cross-item ranking — that's a labelled estimate, not this.
    // When a region cache is cold (e.g. just after a restart) we temporarily fall back
    // to the precompute row, flag prices_warm=false, and warm in the background; the
    // client silently retries so the figure upgrades to live within ~15s.
    const matEntry  = regionPriceCache.get(matRegionId);
    const sellEntry = regionPriceCache.get(sellRegionId);
    const matWarm   = !!(matEntry  && Date.now() < matEntry.expiry);
    const sellWarm  = !!(sellEntry && Date.now() < sellEntry.expiry);
    const pricesWarm = matWarm && sellWarm;

    // Components the pilot builds (ticked + blueprint held): their materials replace the component on the buy list, their job
    // fees and build time are added. Everything else stays a purchase. Needs live prices, so not while the hub is cold.
    const jobMats = IM.jobMaterials(materials, runs, meFactor);
    const ownedByBp = bestByBlueprint(getCached(`session:${characterId}`)?.blueprints);
    // Your multipliers and job fees for building components: used here and by the chain and shopping-list routes.
    const pilotFor = async () => {
      const rxLoaded   = rxFull;
      const mfgSetup   = componentSetups.mfg;
      const timeFor    = await componentTimeFor({ skillMap, setup: mfgSetup, reactionSetup: rxLoaded.setup });
      const matMultFor = await componentMatMultFor({ skillMap, setup: mfgSetup, reactionSetup: rxLoaded.setup });
      const facts      = await blueprintFacts();
      const jobFee = (bpId, mats, jobRuns) => {
        const f = facts.info.get(bpId);
        const react = f?.activity_id === 9;
        const cs = react ? rxLoaded : { setup: mfgSetup, systemId: targetSystemId, facilityTaxDecimal };
        const m  = react ? IM.reactionModifiers(cs.setup, f?.group_id, skillMap) : IM.modifiersForProduct(cs.setup, f?.group_id);
        return IM.jobCost({
          eiv: IM.estimatedItemValue(mats, jobRuns, adjustedPrices),
          sci: IM.costIndexFor(activityIndices, react ? 'reaction' : 'manufacturing', cs.systemId),
          costMult: m.costMult, facilityTaxDecimal: cs.facilityTaxDecimal, activity: react ? 'reaction' : 'manufacturing',
        }).total;
      };
      return { ownedByBp, timeFor, matMultFor, jobFee };
    };
    let chain = null;          // expandBuilds() result when at least one component is built
    let pricedMats = jobMats;   // what is bought at the hub: the product's materials, built components swapped for theirs
    let ignoredBuildIds = [];
    if (matWarm && Array.isArray(buildIds) && buildIds.length > 0) {
      const book = await recipeBook();
      const buildSet = ownedBuildSet(buildIds, book, ownedByBp);
      ignoredBuildIds = buildIds.map(Number).filter(id => !buildSet.has(id));
      if (buildSet.size > 0) {
        chain = expandBuilds(jobMats.map(m => ({ material_id: m.material_id, qty: m.qty })), buildSet, book, await pilotFor());
        pricedMats = chain.raw;
        componentFees = chain.fees;
        totalJobCost += componentFees;
        const names = await dbAll(`SELECT type_id, name FROM items WHERE type_id IN (${chain.built.map(() => '?').join(',')})`, chain.built.map(b => b.type_id));
        const nameOf = new Map(names.map(n => [n.type_id, n.name]));
        for (const b of chain.built) b.name = nameOf.get(b.type_id) || `Type ${b.type_id}`;
      }
    }

    // Material cost — live source-hub (station-first) sell prices × the job's real material
    // quantities (single rounding per job, ≥ 1 per run).
    let totalMaterialCost = 0;
    // How each material was priced: from the hub's own sell orders, imported from Jita for
    // whatever the hub can't supply, or short on both. Drives the notices and the Jita haul leg.
    const materialSourcing = [];
    const rawHubPrices  = matWarm ? getRawHubPrices(matRegionId) : null;
    const rawJitaPrices = getRawJitaPrices();
    if (!rawJitaPrices && matRegionId !== 10000002) kickRegionWarm(10000002);   // imports can't be priced until Jita is loaded
    const priceLines = (lines) => {
      let total = 0;
      const sourcing = [];
      for (const m of lines) {
        const pb = HP.priceBuy({
          hubPrices: rawHubPrices, jitaPrices: rawJitaPrices,
          typeId: m.material_id, qty: m.qty, hubIsJita: matRegionId === 10000002,
          history: market.historyPriceMap.get(m.material_id) || 0,   // last resort only; tagged scope 'history'
        });
        total += pb.cost;
        sourcing.push({
          material_id: m.material_id, qty: m.qty, scope: pb.scope,
          hub_qty: pb.hubQty, jita_qty: pb.jitaQty, unfilled_qty: pb.unfilledQty,
          unit_cost: pb.unit, cost: pb.cost, hub_cost: pb.hubCost, import_cost: pb.jitaCost + pb.unfilledCost,
          approx: pb.approx, short_stock: pb.shortStock,
        });
      }
      return { total, sourcing };
    };
    if (matWarm) {
      const priced = priceLines(pricedMats);
      totalMaterialCost = priced.total;
      materialSourcing.push(...priced.sourcing);
    } else {
      // Cold — temporary precompute fallback (ME-scaled) + background warm.
      const precompMat = await dbGet(
        'SELECT material_cost FROM precomputed_profits WHERE product_id = ? AND region_id = ?',
        [product_id, matRegionId]
      );
      totalMaterialCost = (precompMat?.material_cost || 0) * meFactor * runs;
      if (!regionWarmingSet.has(matRegionId)) {
        regionWarmingSet.add(matRegionId);
        fetchRegionPrices(matRegionId)
          .then(prices => setRegionPriceCache(matRegionId, prices))
          .catch(() => {})
          .finally(() => regionWarmingSet.delete(matRegionId));
      }
    }

    // Sell price — live sell-hub price, precompute fallback when cold.
    let unitSell = 0;
    // 'hub'/'region' = the sell hub's own lowest sell; 'jita' = the hub has none listed, so the
    // estimate is Jita's lowest sell (and the sale is assumed to happen at Jita); null = unknown.
    let sellScope = null;
    let sellOrdersSeen = null;      // units listed at the sell hub (thin-book notice)
    let sellHubBuy = 0;             // that hub's highest buy order
    if (sellWarm) {
      const sp = getHubPrices(sellRegionId)?.[product_id];
      unitSell  = sp?.sell || 0;
      sellScope = sp ? (sp.sellScope || null) : null;
      sellHubBuy = getRawHubPrices(sellRegionId)?.[product_id]?.buy || 0;
      const sd = HP.depthFor(getRawHubPrices(sellRegionId), product_id);
      sellOrdersSeen = sd && Number.isFinite(sd.total) ? sd.total : null;
    } else {
      const precompSell = await dbGet(
        'SELECT sell_price FROM precomputed_profits WHERE product_id = ? AND region_id = ?',
        [product_id, sellRegionId]
      );
      unitSell = precompSell?.sell_price || 0;
      if (!regionWarmingSet.has(sellRegionId)) {
        regionWarmingSet.add(sellRegionId);
        fetchRegionPrices(sellRegionId)
          .then(prices => setRegionPriceCache(sellRegionId, prices))
          .catch(() => {})
          .finally(() => regionWarmingSet.delete(sellRegionId));
      }
    }

    const productUnits = (blueprint.product_quantity || 1) * runs;
    const sellPrice    = unitSell * productUnits;

    // ── Sales fees (broker fee + transaction tax) ─────────────────────────
    // Standings are looked up by sell hub — that is where the order is placed. If the sell hub
    // has none listed and the price is Jita's, the sale (and its fees and freight) is at Jita.
    const sellFromJita = sellScope === 'jita';
    const feeRegionId  = sellFromJita ? 10000002 : sellRegionId;
    const {
      brokerFeeRate, transactionTaxRate,
      brokerRelations, accounting, factionStanding, corpStanding,
    } = hubFeeRates(skillMap, standings, feeRegionId);

    const brokerFee      = sellPrice * brokerFeeRate;
    const transactionTax = sellPrice * transactionTaxRate;
    const totalSalesTax  = brokerFee + transactionTax;

    // ── Haulage (Box 5) — Phase 2 ─────────────────────────────────────────
    // Supports user_defined (ISK/m³, ISK/jump, flat), red_frog, black_frog,
    // pushx, and self_haul methods.
    // Requires packaged_volume in items table (populated by sde-import.js).
    // Silently returns 0 when volumes or rates are absent — no breaking change.
    const haulEnabled = !!(settings?.haul_enabled);
    // With built components the goods to haul are the raw materials, already at job quantity (so no ME factor on top).
    const haulMaterials = chain
      ? { materials: chain.raw.map(r => ({ material_id: r.material_id, quantity: r.qty / (runs * meFactor) })), meFactor }
      : { materials, meFactor };
    const { leg1Cost, leg2Cost, leg1VolM3, leg2VolM3, leg1EffM3, leg2EffM3,
            leg1Contracts, leg2Contracts, leg1Jumps, leg2Jumps,
            legJCost, legJVolM3, legJJumps, legJRouteKnown, leg1RouteKnown, leg2RouteKnown } =
      await calcHaulLegs({ haulEnabled, settings, matRegionId, sellRegionId: feeRegionId, ...haulMaterials, blueprint, product_id, runs,
                           materialSourcing: matWarm ? materialSourcing : null });
    const totalHaulCost = leg1Cost + leg2Cost + legJCost;
    const leg1Method = settings?.leg1_method || 'user_defined';
    const leg2Method = settings?.leg2_method || 'user_defined';
    const leg1Configured = haulEnabled && (leg1Method !== 'user_defined'
      || (settings?.leg1_haul_rate || 0) > 0 || (settings?.leg1_isk_per_jump || 0) > 0 || (settings?.leg1_flat_total || 0) > 0);

    // One trip bringing everything on a shopping list to the build system; null when haulage isn't set up or nothing is bought.
    const haulFor = async (lines, sourcing) => {
      if (!leg1Configured || lines.length === 0) return { fromHub: null, fromJita: null, routeKnown: true };
      const h = await calcHaulLegs({
        haulEnabled, settings, matRegionId, sellRegionId: matRegionId, meFactor: 1, runs: 1, blueprint: { product_quantity: 1 },
        materials: lines.map(l => ({ material_id: l.material_id, quantity: l.qty })), product_id: lines[0].material_id,
        materialSourcing: sourcing,
      });
      const routeKnown = h.leg1RouteKnown && h.legJRouteKnown;
      // The buy hub's trip, and the second one from Jita for what the hub can't supply.
      return { fromHub: (routeKnown && h.leg1Cost) || null, fromJita: (routeKnown && h.legJCost) || null, routeKnown };
    };

    // ── Make it or buy it? ─────────────────────────────────────────────────
    // The same units bought at the sell hub and hauled to the build system with the materials-in settings.
    let bought = null;
    if (sellWarm) {
      const pb = HP.priceBuy({
        hubPrices: getRawHubPrices(sellRegionId), jitaPrices: rawJitaPrices,
        typeId: product_id, qty: productUnits, hubIsJita: sellRegionId === 10000002,
      });
      if (pb.cost > 0 && pb.unfilledQty < productUnits) {
        const h = await calcHaulLegs({
          haulEnabled, settings, matRegionId: sellRegionId, sellRegionId,
          materials: [{ material_id: product_id, quantity: blueprint.product_quantity || 1 }], meFactor: 1, blueprint, product_id, runs,
          materialSourcing: [{ material_id: product_id, qty: productUnits, jita_qty: pb.jitaQty, unfilled_qty: pb.unfilledQty }],
        });
        bought = { goods: pb.cost, haul: h.leg1Cost + h.legJCost, from_jita: pb.jitaQty > 0 };
      }
    }

    // ── Invention overhead (T2 items only) ────────────────────────────────
    const inventionCostData = await calcInventionCost({
      invParent, decr, decryptor_type, skillMap, settings, targetSystemId,
      adjustedPrices, activityIndices, productEivPerRun: IM.estimatedItemValue(materials, 1, adjustedPrices),
      matWarm, matEntry, runs,
    });
    const inventionTotal = inventionCostData?.total || 0;

    // ── True profit ────────────────────────────────────────────────────────
    const trueProfit = sellPrice - brokerFee - transactionTax - totalMaterialCost - totalJobCost - totalHaulCost - inventionTotal;
    const trueMargin = sellPrice > 0 ? (trueProfit / sellPrice) * 100 : 0;

    // A comparison needs every material priced; an unknown cost must never make building look cheaper.
    let makeOrBuy = null;
    if (bought && matWarm && materialSourcing.every(l => l.cost > 0)) {
      const make = { goods: totalMaterialCost + totalJobCost + inventionTotal, haul: leg1Cost + legJCost };
      const makeTotal = make.goods + make.haul;
      const buyTotal  = bought.goods + bought.haul;
      const usedIn = await dbAll(
        `SELECT DISTINCT i.name FROM blueprint_materials bm
           JOIN blueprints b ON b.blueprint_id = bm.blueprint_id
           JOIN items i ON i.type_id = b.product_id
          WHERE bm.material_id = ? ORDER BY i.name LIMIT 3`,
        [product_id]
      );
      makeOrBuy = {
        units: productUnits,
        make: { ...make, total: makeTotal },
        buy:  { ...bought, total: buyTotal },
        verdict: makeTotal < buyTotal ? 'make' : 'buy',
        saves: Math.abs(buyTotal - makeTotal),
        used_in: usedIn.map(r => r.name),
        haul_included: haulEnabled,
      };
    }

    // ── Effective build time + ISK/hr (v1.17.0) ───────────────────────────
    // Manufacturing time stacks multiplicatively: TE × Industry × Advanced
    // Industry × structure TE bonus × Beancounter (BX) implant. This is where
    // industry implants actually affect profitability (throughput), not material cost.
    const baseBuildSeconds   = (blueprint.build_time || 0) * runs;
    const industryLvl        = skillMap[3380] || 0;          // Industry: -4%/lvl mfg time
    const advIndustryLvl     = skillMap[3388] || 0;          // Advanced Industry: -3%/lvl all jobs
    const structureTeBonus   = setup.structure ? (1 - setup.structure.timeMult) * 100 : 0;   // refinery: Tatara 25% reaction time
    // Best manufacturing-time implant the character has plugged in (if any).
    const mfgImplant = isReaction ? null : ((implants || [])
      .map(id => INDUSTRY_IMPLANTS[id])
      .filter(imp => imp && imp.kind === 'mfg_time')
      .sort((a, b) => b.pct - a.pct)[0] || null);
    // Skills + blueprint TE + structure and the rigs covering this product (their TE bonus
    // was previously ignored) + implant, via the shared module. Science skills the blueprint
    // requires each cut manufacturing time 1%/level. Reactions: Reactions skill only (Advanced Industry doesn't apply).
    const requiredSkills = isReaction ? [] : await dbAll(
      'SELECT skill_id FROM blueprint_skills WHERE blueprint_id = ? AND activity_id = 1',
      [blueprint.blueprint_id]
    );
    const timeMult = isReaction
      ? mods.timeMult   // Reactions skill × refinery × reactor time rigs (IM.reactionModifiers)
      : IM.timeMultiplier({
          skillMap, requiredSkills, blueprintTe: baseTE || 0,
          modsTimeMult: mods.timeMult, implantPct: mfgImplant ? mfgImplant.pct : 0,
        });

    const effectiveBuildSeconds = baseBuildSeconds * timeMult;
    // ISK/hr covers the whole chain: this job plus every component job you build.
    const chainSeconds = chain ? chain.seconds : 0;
    const buildHours  = (effectiveBuildSeconds + chainSeconds) / 3600;
    const iskPerHour  = buildHours > 0 ? trueProfit / buildHours : 0;

    const own = {
      // Only while the material hub's prices are live.
      chainKit: pricesReady({ matRegionId, matWarm, jitaLoaded: !!rawJitaPrices }) ? async () => ({ book: await recipeBook(), pilot: await pilotFor(), priceLines, haulFor }) : null,
      matRegionId,
      materials,
      // For "your figures": your own run time, your skills/structure, and every blueprint you hold (components included).
      ownSeconds: blueprint.build_time || 0,
      skillMap,
      setup: componentSetups.mfg,
      reactionSetup: componentSetups.reaction,
      ownedByBp,
      buildIds: Array.isArray(buildIds) ? buildIds : [],
      materialMult: IM.blueprintMeMult(me) * mods.matMult,
      timeMult: isReaction
        ? mods.timeMult
        : IM.timeMultiplier({ skillMap, requiredSkills, blueprintTe: te, modsTimeMult: mods.timeMult }),
    };

    // Reprocessing implant (informational — FORGE prices materials at market, not reprocess yield)
    const reprocImplant = (implants || [])
      .map(id => INDUSTRY_IMPLANTS[id])
      .filter(imp => imp && imp.kind === 'reprocessing')
      .sort((a, b) => b.pct - a.pct)[0] || null;

    // A reaction with no refinery saved shows no structure: the manufacturing complex does not apply to it.
    const shownStructureId = isReaction ? (setup.structureTypeId || null) : (settings?.structure_type_id || null);
    const structureLabel = shownStructureId
      ? (IM.STRUCTURES[shownStructureId]?.name || (isReaction ? 'Refinery' : 'Engineering Complex'))
      : 'NPC Station';

    return { status: 200, own, body: {
      make_or_buy: makeOrBuy,
      product_id,
      runs,
      sell_price: sellPrice,   // for everything the runs make
      units: productUnits,

      // Box 1 — materials (source hub sell price, ME-adjusted)
      total_material_cost: totalMaterialCost,

      // Box 2 — manufacturing fees
      mfg_fees: {
        total:                totalJobCost,
        system_cost_index:    systemJobCost,
        system_cost_bonuses:  0,   // placeholder — structure/rig cost bonuses not yet modelled
        facility_tax:         facilityTaxCost,
        scc_surcharge:        sccSurcharge,
        alpha_clone_tax:      0,   // Alpha clones pay an extra 0.25% (IM.ALPHA_CLONE_TAX); FORGE targets Omega pilots
        estimated_item_value: eiv,
        component_fees:       componentFees,   // install fees of the components you build (included in total)
        effective_me_pct:     effectiveME,  // for tooltip display
      },

      // Box 3 — sales fees
      sales_tax: {
        total:                    totalSalesTax,
        broker_fee:               brokerFee,
        broker_fee_rate:          brokerFeeRate,
        broker_relations_level:   brokerRelations,
        faction_standing:         factionStanding,
        corp_standing:            corpStanding,
        transaction_tax:          transactionTax,
        transaction_tax_rate:     transactionTaxRate,
        accounting_level:         accounting,
      },

      // Box 5 — haulage (Phase 2)
      haul_cost: {
        total:                     totalHaulCost,
        leg1_cost:                 leg1Cost,
        leg2_cost:                 leg2Cost,
        // Import leg: Jita → build system for what the buy hub can't supply (Leg 1 settings).
        import_leg_cost:           legJCost,
        import_leg_volume_m3:      legJVolM3,
        import_leg_jumps:          legJJumps,
        import_leg_route_known:    legJRouteKnown,
        leg1_route_known:          leg1RouteKnown,
        leg2_route_known:          leg2RouteKnown,
        leg2_configured:           haulEnabled && (leg2Method !== 'user_defined'
                                     || (settings?.leg2_haul_rate || 0) > 0 || (settings?.leg2_isk_per_jump || 0) > 0
                                     || (settings?.leg2_flat_total || 0) > 0),
        haul_enabled:              haulEnabled,
        leg1_configured:           leg1Configured,
        leg1_volume_m3:            leg1VolM3,
        leg2_volume_m3:            leg2VolM3,
        // Phase 1 compat: leg1_rate / leg2_rate = raw ISK/m³ from user_defined
        leg1_rate:                 settings?.leg1_haul_rate || 0,
        leg2_rate:                 settings?.leg2_haul_rate || 0,
        // Phase 2 fields
        leg1_method:               leg1Method,
        leg2_method:               leg2Method,
        leg1_jumps:                leg1Jumps,
        leg2_jumps:                leg2Jumps,
        leg1_isk_per_m3_effective: leg1EffM3,
        leg2_isk_per_m3_effective: leg2EffM3,
        leg1_contracts:            leg1Contracts,
        leg2_contracts:            leg2Contracts,
        leg1_collateral:           settings?.leg1_collateral || 0,
        leg2_collateral:           settings?.leg2_collateral || 0,
        leg1_service_label:        settings?.leg1_service_label || null,
        leg2_service_label:        settings?.leg2_service_label || null,
        leg1_self_ship:            settings?.leg1_self_ship || null,
        leg2_self_ship:            settings?.leg2_self_ship || null,
        provider_rates_as_of:      leg1Method in HAUL_PROVIDERS || leg2Method in HAUL_PROVIDERS
                                     ? (HAUL_PROVIDERS[leg1Method] || HAUL_PROVIDERS[leg2Method])?.rates_as_of
                                     : null,
      },

      // Which components are built (your ticks, blueprint held) and which stay bought. null = everything bought.
      build_chain: chain ? {
        built: chain.built.map(b => ({
          type_id: b.type_id, name: b.name, units: b.units, runs: b.runs, me: b.me, te: b.te,
          seconds: Math.round(b.seconds), job_fee: b.fee,
        })),
        seconds: Math.round(chain.seconds), job_fees: chain.fees,
        ignored_ids: ignoredBuildIds,   // ticked, but you hold no blueprint for them: bought
      } : null,

      // Box 4b — invention overhead (T2 items only; null for T1/reaction products)
      invention_cost: inventionCostData,

      // Box 4 + summary — true profit
      true_profit: trueProfit,
      true_margin: trueMargin,

      // Throughput — effective build time + ISK/hr (v1.17.0).
      // Where industry implants actually affect profitability.
      time: {
        base_build_seconds:      baseBuildSeconds,
        effective_build_seconds: Math.round(effectiveBuildSeconds),
        chain_seconds:           Math.round(chainSeconds),     // component jobs you build (0 = everything bought)
        total_seconds:           Math.round(effectiveBuildSeconds + chainSeconds),
        isk_per_hour:            iskPerHour,
        te_pct:                  te || 0,
        industry_level:          industryLvl,
        advanced_industry_level: advIndustryLvl,
        structure_te_bonus_pct:  structureTeBonus,
        time_multiplier:         timeMult,   // blueprint TE × skills (incl. science) × structure × applicable rigs × implant
        is_reaction:    isReaction,   // manufacturing implants don't touch reactions
        mfg_implant:    mfgImplant   ? { name: mfgImplant.name,   pct: mfgImplant.pct }   : null,
        reproc_implant: reprocImplant ? { name: reprocImplant.name, pct: reprocImplant.pct } : null,
      },

      region_id:        regionId,
      prices_warm:      pricesWarm,
      setup_configured: !!(settings?.system_id),
      manufacturing_setup: {
        system_id:          useRx ? rx.systemId : (settings?.system_id || null),
        system_name:        (useRx ? settings.reaction_system_name : settings?.system_name) || 'Not configured — using Jita IV',
        structure_type_id:  shownStructureId,
        structure_label:    structureLabel,
        rig_ids:            isReaction ? setup.rigs.map(r => r.id) : rigIds,
        facility_tax_pct:   (useRx ? settings.reaction_facility_tax : settings?.facility_tax) || 0,
        sci_raw:            sci,
        // Effective ME breakdown (v1.9.3)
        // For T2 items blueprint_me = T2 BPC base ME (2) + decryptor.me; for T1 = researched BPO ME.
        is_t2:              !!invParent,
        blueprint_me:       baseME,         // combined T2 BPC ME (base + decryptor); T1 = researched BPO ME
        t2_base_me:         invParent ? IM.T2_BPC_BASE_ME : null,
        decryptor_me_bonus: invParent ? decr.me : null,
        structure_me_bonus: structureMeBonus,
        rig_me_bonus:       rigMeBonus,
        effective_me:       effectiveME,
        // Real mechanics (lib/industry-math.js): the one multiplier every material quantity uses,
        // and exactly which saved rigs applied to this product with their true (security-scaled) stats.
        material_multiplier: meFactor,
        structure_cost_mult: mods.costMult,
        system_security:     sysRow ? sysRow.security_status : null,
        security_class:      setup.secClass,
        security_known:      setup.securityKnown,
        product_family:      mods.family,
        product_family_known: mods.familyKnown,
        invalid_rig_ids:     setup.invalidRigIds,
        ignored_rig_ids:     setup.ignoredRigIds,   // real rigs that can't apply (wrong size / NPC station / over 3)
        rigs: setup.rigs.map(r => {
          const ap = mods.appliedRigs.find(a => a.id === r.id);
          return {
            id: r.id, name: r.name, size: r.size,
            applies: !!ap,
            // what THIS item gets from the rig, at the system's security (0 when it doesn't cover the item)
            base_me_pct: ap ? ap.baseMatPct : (r.matPct || r.thukkerMatPct), eff_me_pct: ap ? ap.usedMatPct : 0,
            base_te_pct: r.timePct, eff_te_pct: ap ? ap.usedTimePct : 0,
            security_mult: r.secMult,
          };
        }),
      },

      // Data provenance — so the UI can say when a figure leans on an assumption.
      skills_source:     skillsSource,       // 'session' | 'snapshot' | 'none' (none ⇒ level-0 fees/times)
      skills_updated_at: skillsUpdatedAt,
      // Where the finished item's price came from: 'hub'/'region' = the sell hub's own lowest sell;
      // 'jita' = nothing listed at the sell hub, so Jita's lowest sell (and the sale is assumed at Jita).
      sell_price_scope:  sellWarm ? sellScope : null,
      sell_hub_id:       feeRegionId,
      sell_listing: sellWarm ? {
        units_listed:     sellOrdersSeen,           // units for sale at the sell hub (null = unknown)
        hub_highest_buy:  sellHubBuy,
        spread_ratio:     sellHubBuy > 0 ? (unitSell / sellHubBuy) : null,
      } : null,
      // Of the hub's OWN prices: how many were the hub station vs the region-wide fallback.
      material_price_scope: matWarm
        ? (() => {
            const ms = materials.map(m => rawHubPrices?.[m.material_id]?.sellScope);
            return { hub: ms.filter(x => x === 'hub').length, region: ms.filter(x => x === 'region').length };
          })()
        : null,
      // How each material was priced (hub own orders / imported from Jita / short on both).
      material_sourcing: matWarm ? {
        lines:        materialSourcing,
        jita_lines:   materialSourcing.filter(l => l.scope === 'jita').length,
        mixed_lines:  materialSourcing.filter(l => l.scope === 'mixed').length,
        short_lines:  materialSourcing.filter(l => l.short_stock).length,
        import_cost:  materialSourcing.reduce((a, l) => a + l.import_cost, 0),
        jita_unavailable: !rawJitaPrices && matRegionId !== 10000002,
      } : null,
    } };
}

/**
 * How a pilot's blueprint, skills, structure and build ticks scale material cost and build time; null while prices load.
 * `buildIds` = components ticked "I build this" (only those whose blueprint the pilot holds are built; the AI advisor
 * passes none, so its figures assume every component is bought).
 */
async function yourFactors(characterId, { productId, me, te, regionId, buildIds = [] }) {
  const { status, body, own } = await trueCost(characterId, { product_id: productId, me, te, runs: 1, regionId });
  if (status !== 200 || !body.prices_warm) return null;
  const base = await listChainContext(own.matRegionId);
  if (!base) return null;
  const helpers = await chainHelpers(own);
  return wholeChainFactors(own, base, helpers, ownedBuildSet(buildIds, base, own.ownedByBp));
}

/** Your skills' and structure's time and material multipliers for building components: the same for every row. */
async function chainHelpers(own) {
  return { timeFor: await componentTimeFor(own), matMultFor: await componentMatMultFor(own) };
}

/** Your material cost and total time as ratios of the list's all-bought baseline: product ME/TE, build ticks, skills. */
function wholeChainFactors(own, base, helpers, buildSet) {
  return chainFactors({
    base, materials: own.materials, materialMult: own.materialMult,
    ownSeconds: own.ownSeconds, ownTimeMult: own.timeMult, ownedByBp: own.ownedByBp,
    timeFor: helpers.timeFor, matMultFor: helpers.matMultFor, buildSet,
  });
}

router.post('/api/true-cost', security.apiLimiter, security.verifyEveToken, async (req, res) => {
  try {
    const { status, body } = await trueCost(req.characterId, req.body);
    res.status(status).json(body);
  } catch (err) {
    logger.error('True cost error:', err.message, err.stack?.split('\n')[1]);
    res.status(500).json({ error: clientErrMsg(err) });
  }
});

// The "Make / Buy" labels on item lists: the same calculation, one run of each item, for the rows on screen.
const MAKE_OR_BUY_LIMIT = 50;

router.post('/api/make-or-buy', security.apiLimiter, security.verifyEveToken, async (req, res) => {
  try {
    const { items, regionId, materialRegionId, implants, decryptor_type } = req.body;
    if (!Array.isArray(items) || items.length === 0 || items.length > MAKE_OR_BUY_LIMIT) {
      return res.status(400).json({ error: `items must be a list of 1 to ${MAKE_OR_BUY_LIMIT}` });
    }
    // The pilot's remembered "I build this" ticks (type ids), one list for the whole request; a bad list means no ticks.
    const buildIds = parseBuildIds(req.body.build_ids);
    const results = [];
    let warm = true;
    let chainBase = null;  // the list's recipes and prices, loaded once per request
    let helpers = null;
    for (const item of items) {
      let productId = Number(item?.product_id) || null;
      const blueprintId = Number(item?.blueprint_id) || null;
      if (!productId && blueprintId) {
        const row = await dbGet('SELECT product_id FROM blueprints WHERE blueprint_id = ?', [blueprintId]);
        productId = row?.product_id || null;
      }
      if (!productId) continue;
      const { status, body, own } = await trueCost(req.characterId, {
        product_id: productId, me: item.me, te: item.te, runs: 1, regionId, materialRegionId, build_ids: buildIds,
        implants, decryptor_type,
      });
      if (status !== 200) continue;
      if (!body.prices_warm) warm = false;
      let yours = null;
      if (body.prices_warm) {
        chainBase = chainBase || await listChainContext(own.matRegionId);
        helpers   = helpers   || await chainHelpers(own);   // your skills and structure: the same for every row
        yours = chainBase ? wholeChainFactors(own, chainBase, helpers, ownedBuildSet(buildIds, chainBase, own.ownedByBp)) : null;
      }
      results.push({ product_id: productId, blueprint_id: blueprintId, make_or_buy: body.make_or_buy, yours,
                     figures: listFigures(body) });
    }
    await nameBuilt(results);
    res.json({ results, prices_warm: warm });
  } catch (err) {
    logger.error('Make or buy error:', err.message);
    res.status(500).json({ error: clientErrMsg(err) });
  }
});

/** Replaces each row's built [{typeId, units}] with one entry per component, named, for the "your build choices" marker. */
async function nameBuilt(results) {
  const ids = new Set();
  for (const r of results) for (const b of r.yours?.built || []) ids.add(b.typeId);
  const names = ids.size === 0 ? [] : await dbAll(`SELECT type_id, name FROM items WHERE type_id IN (${[...ids].map(() => '?').join(',')})`, [...ids]);
  const nameOf = new Map(names.map(n => [n.type_id, n.name]));
  for (const r of results) {
    if (!r.yours) continue;
    const merged = new Map();
    for (const b of r.yours.built || []) merged.set(b.typeId, (merged.get(b.typeId) || 0) + b.units);
    r.yours.built = [...merged].map(([typeId, units]) => ({ type_id: typeId, name: nameOf.get(typeId) || `Type ${typeId}`, units }));
  }
}

// ── Production chain, one level ───────────────────────────────────────────────
// The same figures True Profit gives: lib/chain-figures.js with this pilot's multipliers and prices.
const PRICES_LOADING = { error: 'Market prices are still loading — try again in a few seconds.', pricesWarm: false };

router.post('/api/material-breakdown', security.apiLimiter, security.verifyEveToken, async (req, res) => {
  try {
    const typeId = Number(req.body.typeId);
    if (!typeId) return res.status(400).json({ error: 'Missing typeId' });
    const { units, me, regionId, materialRegionId } = req.body;
    const { status, body, own } = await trueCost(req.characterId, { product_id: typeId, regionId, materialRegionId });
    if (status === 404) return res.json({ typeId, manufacturable: false, materials: [] });
    if (status !== 200) return res.status(status).json(body);
    if (!own.chainKit) return res.status(503).json(PRICES_LOADING);
    const { book, pilot, priceLines } = await own.chainKit();
    const price = async (lines) => {
      const p = priceLines(lines);
      return p.sourcing.every((l) => l.cost > 0) ? p.total : null;
    };
    const node = await chainNode({
      typeId, book, pilot, price,
      units: Math.min(1_000_000_000, Math.floor(Number(units)) || 0),
      me: Number.isFinite(me) ? Math.max(-100, Math.min(100, me)) : undefined,
      buildSet: ownedBuildSet(parseBuildIds(req.body.build_ids), book, pilot.ownedByBp),
    });
    if (!node) return res.json({ typeId, manufacturable: false, materials: [] });

    const ids = [typeId, ...node.materials.map((m) => m.materialId)];
    const marks = ids.map(() => '?').join(',');
    const items = new Map((await dbAll(`SELECT type_id, name, pi_tier FROM items WHERE type_id IN (${marks})`, ids)).map((r) => [r.type_id, r]));
    const recipes = new Map((await dbAll(`SELECT product_id, activity_id FROM blueprints WHERE product_id IN (${marks})`, ids)).map((r) => [r.product_id, r]));
    const holds = (id) => pilot.ownedByBp.has(book.bpByProduct[id]);

    res.json({
      typeId,
      manufacturable:  true,
      activityId:      recipes.get(typeId)?.activity_id ?? 1,
      runs:            node.runs,
      units:           node.units,
      productQuantity: node.productQuantity,
      blueprintOwned:  holds(typeId),
      self:            node.self,
      materials: node.materials.map((m) => {
        const can = recipes.has(m.materialId);
        return {
          ...m,
          name:           items.get(m.materialId)?.name || `Type ${m.materialId}`,
          priceScope:     priceLines([{ material_id: m.materialId, qty: m.quantity }]).sourcing[0].scope,
          canManufacture: can,
          activityId:     can ? recipes.get(m.materialId).activity_id ?? 1 : null,
          blueprintOwned: can && holds(m.materialId),
          piTier:         items.get(m.materialId)?.pi_tier ?? null,
          recommendation: m.build !== null && (m.buy === null || m.build < m.buy) ? 'build' : 'buy',
        };
      }),
    });
  } catch (err) {
    logger.error('Material breakdown error:', err.message);
    res.status(500).json({ error: clientErrMsg(err) });
  }
});

// ── Shopping list for the Components page ─────────────────────────────────────
// What to buy for the quantities asked for: parts you Build are swapped for their ingredients, stock you own comes off,
// and what is left travels as one haulage trip.
const LIST_LIMIT = 500, LIST_MAX_UNITS = 1_000_000;
const whole = (n) => Number.isInteger(n) && n > 0;

router.post('/api/shopping-list', security.apiLimiter, security.verifyEveToken, async (req, res) => {
  try {
    const { items, regionId, materialRegionId, use_stock } = req.body;
    if (!Array.isArray(items) || items.length === 0 || items.length > LIST_LIMIT
        || !items.every(i => whole(i?.typeId) && whole(i?.units) && i.units <= LIST_MAX_UNITS)) {
      return res.status(400).json({ error: `items must be 1 to ${LIST_LIMIT} parts, each with a quantity of 1 to ${LIST_MAX_UNITS}` });
    }

    let own = null;
    for (const item of items) {
      const answer = await trueCost(req.characterId, { product_id: item.typeId, regionId, materialRegionId });
      if (answer.status === 404) continue;
      if (answer.status !== 200) return res.status(answer.status).json(answer.body);
      own = answer.own;
      break;
    }
    if (!own) return res.status(400).json({ error: 'None of these can be built.' });
    if (!own.chainKit) return res.status(503).json(PRICES_LOADING);
    const { book, pilot, priceLines, haulFor } = await own.chainKit();

    const assets = getCached(`session:${req.characterId}`)?.assets;
    const totals = (stacks) => stacks.reduce((m, a) => m.set(a.type_id, (m.get(a.type_id) || 0) + a.quantity), new Map());
    const owned = totals(assets || []);   // what you hold, whether or not you want it used
    const stock = totals(spendableStock(assets, !!use_stock, req.body.buy_ids));

    const ticked = parseBuildIds(req.body.build_ids);
    const buildSet = ownedBuildSet(ticked, book, pilot.ownedByBp);
    const built = expandBuilds(items.map(i => ({ material_id: i.typeId, qty: i.units })), buildSet, book, pilot, stock);
    const bought = built.raw.filter(l => l.qty > 0);
    const priced = priceLines(bought);
    const sourceOf = new Map(priced.sourcing.map(s => [s.material_id, s]));

    // A part being built shows too when you hold some, so you can choose whether to spend it.
    // Stock only ever comes off what jobs consume, never off what you asked for: no choice to offer on that.
    const asked = new Map(items.map(i => [i.typeId, i.units]));
    const spendable = (id) => owned.get(id) > 0 && built.need.get(id) > (asked.get(id) || 0);
    const parts = built.built.filter(j => spendable(j.type_id));
    const ids = [...built.raw.map(l => l.material_id), ...parts.map(j => j.type_id)];
    const names = new Map((await dbAll(`SELECT type_id, name FROM items WHERE type_id IN (${ids.map(() => '?').join(',')})`, ids))
      .map(r => [r.type_id, r.name]));
    const lines = built.raw.map((l) => {
      const need = built.need.get(l.material_id);
      const source = sourceOf.get(l.material_id);
      return {
        typeId: l.material_id, name: names.get(l.material_id) || `Type ${l.material_id}`,
        need, have: need - l.qty, toBuy: l.qty, ...(spendable(l.material_id) && { owned: owned.get(l.material_id) }),
        cost: l.qty === 0 ? 0 : source.cost > 0 ? source.cost : null,
        priceScope: source?.scope ?? null,
      };
    }).concat(parts.map((j) => {
      const need = built.need.get(j.type_id);
      return {
        typeId: j.type_id, name: names.get(j.type_id) || `Type ${j.type_id}`,
        need, have: need - j.units, toBuy: 0, owned: owned.get(j.type_id), building: j.units, cost: 0, priceScope: null,
      };
    })).sort((a, b) => a.name.localeCompare(b.name));

    const goods = lines.every(l => l.cost !== null) ? priced.total : null;
    const { fromHub, fromJita, routeKnown } = await haulFor(bought, priced.sourcing);
    res.json({
      lines, goods, haulingHub: fromHub, haulingJita: fromJita,
      total: goods === null ? null : goods + (fromHub || 0) + (fromJita || 0),
      haulRouteKnown: routeKnown, stockKnown: !!assets,
      // Ticked Build but listed here as a purchase: no blueprint for it is held.
      ignoredIds: ticked.map(Number).filter(id => !buildSet.has(id) && ids.includes(id)),
    });
  } catch (err) {
    logger.error('Shopping list error:', err.message);
    res.status(500).json({ error: clientErrMsg(err) });
  }
});

module.exports = router;
module.exports.yourFactors = yourFactors;
module.exports.trueCost = trueCost;
module.exports.listFigures = listFigures;
module.exports.panelFigures = async (characterId, input) => {
  const { status, body } = await trueCost(characterId, input);
  const f = status === 200 ? listFigures(body) : null;
  return f && { ...f, material_cost: body.total_material_cost };
};
