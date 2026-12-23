'use strict';
// Which copy of a blueprint the pilot would use: an original first, then the better researched copy.
// One rule, shared by the AI advisor and the lists' "your figures".

/** True when blueprint `a` is the better one to build from than `b` (b missing = a wins). */
function better(a, b) {
  if (!b) return true;
  if ((a.runs === -1) !== (b.runs === -1)) return a.runs === -1;
  if (a.material_efficiency !== b.material_efficiency) return a.material_efficiency > b.material_efficiency;
  return a.time_efficiency > b.time_efficiency;
}

const clamp = (v, max) => Math.max(0, Math.min(max, Number(v) || 0));

/** blueprint type_id → { me, te } of the best copy held (ME capped at 10, TE at 20, as in game). */
function bestByBlueprint(blueprints) {
  const best = new Map();
  for (const b of blueprints || []) if (better(b, best.get(b.type_id))) best.set(b.type_id, b);
  const out = new Map();
  for (const [id, b] of best) out.set(id, { me: clamp(b.material_efficiency, 10), te: clamp(b.time_efficiency, 20) });
  return out;
}

module.exports = { better, bestByBlueprint };
