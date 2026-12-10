// PI Planner — the three saved-plan slots for the selected character. Opening one fills in the form and runs it;
// the last one used is reopened automatically next time.

import { useEffect, useRef, useState, type FC } from 'react';
import { apiGet, apiPost } from '../api/client';
import type { PiPlanInputs, SavedPiPlan } from '../utils/piSavedPlan';

interface SavedResponse { characterId: number; characterName: string | null; plans: SavedPiPlan[]; }

interface Props {
  token:   string;
  /** What is in the form now, or null when there is nothing worth saving yet. */
  current: PiPlanInputs | null;
  regionName: (regionId: number) => string;
  onOpen:  (plan: PiPlanInputs) => void;
}

const SLOTS = [1, 2, 3];
const lastKey = (characterId: number) => `forge_pi_last_plan_${characterId}`;
const rememberLast = (characterId: number, slot: number) => {
  try { localStorage.setItem(lastKey(characterId), String(slot)); } catch { /* storage blocked: newest plan opens */ }
};
const readLast = (characterId: number): number | null => {
  try { return Number(localStorage.getItem(lastKey(characterId))) || null; } catch { return null; }
};

const PiSavedPlans: FC<Props> = ({ token, current, regionName, onOpen }) => {
  const [data,       setData]       = useState<SavedResponse | null>(null);
  const [activeSlot, setActiveSlot] = useState<number | null>(null);
  const [busy,       setBusy]       = useState(false);
  const [error,      setError]      = useState<string | null>(null);
  const openedFor = useRef<number | null>(null);
  const onOpenRef = useRef(onOpen);
  useEffect(() => { onOpenRef.current = onOpen; });

  useEffect(() => {
    let stale = false;
    apiGet<SavedResponse>('/api/pi-planner/saved', token)
      .then(d => {
        if (stale) return;
        setData(d); setError(null);
        // Only when the character changes — a routine token refresh must not overwrite what is being typed.
        if (openedFor.current === d.characterId) return;
        openedFor.current = d.characterId;
        const last = d.plans.find(p => p.slot === readLast(d.characterId))
          ?? [...d.plans].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
        setActiveSlot(last?.slot ?? null);
        if (last) onOpenRef.current(last);
      })
      .catch(() => { if (!stale) setError('Could not load your saved plans.'); });
    return () => { stale = true; };
  }, [token]);

  if (!data) {
    return (
      <aside className="pi-planner-saved" aria-label="Saved plans">
        <span className="pi-section-label">Saved plans</span>
        {error
          ? <div className="pi-state-msg pi-error-msg">{error}</div>
          : <span className="pi-planner-saved-hint">Loading…</span>}
      </aside>
    );
  }

  const send = (path: string, body: unknown, then: () => void) => {
    setBusy(true); setError(null);
    apiPost<SavedResponse>(path, body, token)
      .then(d => { setData(d); then(); })
      .catch(() => setError('That did not save. Please try again.'))
      .finally(() => setBusy(false));
  };

  const save = (slot: number) => {
    if (!current) return;
    send('/api/pi-planner/saved', { slot, ...current }, () => { setActiveSlot(slot); rememberLast(data.characterId, slot); });
  };

  const open = (plan: SavedPiPlan) => {
    setActiveSlot(plan.slot);
    rememberLast(data.characterId, plan.slot);
    onOpen(plan);
  };

  const remove = (slot: number) => {
    if (!window.confirm(`Delete saved plan ${slot}?`)) return;
    send('/api/pi-planner/saved/delete', { slot }, () => setActiveSlot(s => (s === slot ? null : s)));
  };

  const label = (p: SavedPiPlan) => {
    const names = p.targets.slice(0, 2).map(t => t.name).join(', ');
    return p.targets.length > 2 ? `${names} +${p.targets.length - 2}` : names;
  };

  return (
    <aside className="pi-planner-saved" aria-label="Saved plans">
      <span className="pi-section-label">
        Saved plans{data.characterName ? ` — ${data.characterName}` : ''}
      </span>
      <span className="pi-planner-saved-hint">
        {data.plans.length ? 'Click a plan to bring it back.' : 'Fill in the planner, then save it here.'}
      </span>
      <div className="pi-planner-saved-slots">
        {SLOTS.map(slot => {
          const plan = data.plans.find(p => p.slot === slot);
          if (!plan) {
            return (
              <div key={slot} className="pi-planner-saved-slot empty">
                <button
                  type="button" className="pill-filter" disabled={!current || busy} onClick={() => save(slot)}
                  title={current ? 'Save what is filled in on the planner' : 'Pick a target first'}
                >
                  + Save as plan {slot}
                </button>
              </div>
            );
          }
          return (
            <div key={slot} className={`pi-planner-saved-slot${activeSlot === slot ? ' active' : ''}`}>
              <button type="button" className="pi-planner-saved-open" onClick={() => open(plan)}>
                <strong>{label(plan)}</strong>
                <span>{regionName(plan.regionId)} · {plan.colonySlots} slots · {plan.mode}</span>
              </button>
              <div className="pi-planner-saved-actions">
                <button
                  type="button" className="pill-filter" disabled={!current || busy}
                  onClick={() => { if (window.confirm(`Replace saved plan ${slot} with what is filled in on the planner?`)) save(slot); }}
                >
                  Replace
                </button>
                <button type="button" className="pill-filter" disabled={busy} onClick={() => remove(slot)}>Delete</button>
              </div>
            </div>
          );
        })}
      </div>
      {error && <div className="pi-state-msg pi-error-msg">{error}</div>}
    </aside>
  );
};

export default PiSavedPlans;
