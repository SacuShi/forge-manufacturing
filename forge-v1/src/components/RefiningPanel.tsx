/**
 * Item panel → Refining: what refining this item gives YOU — the yield from your saved refining location and your refiner
 * character's skills, and what comes out of one batch (each product with its own m³). Shown only for items that can be
 * refined. With no saved setup it says so and links to Setup → Refining; it never shows a made-up yield.
 */
import { useEffect, useState, type FC } from 'react';
import { apiGet } from '../api/client';
import type { RefiningItemResponse } from '../types';
import CollapseBox from './CollapseBox';

interface Props {
  typeId:       number | null;
  token:        string | null;
  onOpenSetup:  () => void;
  /** Bumped when the refining setup is saved, so an open item refreshes */
  refreshKey?:  number;
}

const fmt = (n: number | null | undefined, dp = 2) => (n == null ? '—' : n.toLocaleString(undefined, { maximumFractionDigits: dp }));

const RefiningPanel: FC<Props> = ({ typeId, token, onOpenSetup, refreshKey = 0 }) => {
  // A non-default saved location picked here; it belongs to the item it was picked for.
  const [pick, setPick] = useState<{ typeId: number | null; name: string | null }>({ typeId: null, name: null });
  const location = pick.typeId === typeId ? pick.name : null;
  // The refining implant picked here ('' = whatever the refiner has plugged in). It is about the character, so it stays across items.
  const [implant, setImplant] = useState('');
  // Closed for every item; kept here so that changing the location does not close the box.
  const [openFor, setOpenFor] = useState<number | null>(null);
  // The answer is kept with the item it answers, so a slow reply for the previous item is never shown for this one.
  const requestKey = typeId && token ? `${typeId}|${location ?? ''}|${implant}|${refreshKey}` : null;
  const [answer, setAnswer] = useState<{ typeId: number; data: RefiningItemResponse | null } | null>(null);

  useEffect(() => {
    if (!requestKey || !typeId || !token) return;
    let cancelled = false;
    const params = new URLSearchParams();
    if (location) params.set('location', location);
    if (implant) params.set('implant', implant);
    const q = params.size ? `?${params}` : '';
    apiGet<RefiningItemResponse>(`/api/refining/item/${typeId}${q}`, token)
      .then((r) => { if (!cancelled) setAnswer({ typeId, data: r }); })
      .catch(() => { if (!cancelled) setAnswer({ typeId, data: null }); });
    return () => { cancelled = true; };
  }, [requestKey, typeId, token, location, implant]);

  // While a changed location or implant is loading, the same item's previous figures stay up so the box does not blink.
  const data = requestKey && answer?.typeId === typeId ? answer.data : null;
  const r = data?.reprocessing;
  if (!data?.refinable || !r) return null;
  const basis = r.yield_basis;
  const known = r.yield_pct != null && !basis.needs;
  const saved = basis.saved_locations ?? [];

  return (
    <CollapseBox tone="refining" title="Refining" open={openFor === typeId} onToggle={() => setOpenFor(openFor === typeId ? null : typeId)}
      summary={known ? `${fmt(r.yield_pct)}% yield` : <span className="collapse-warn">50% default</span>}>
      {saved.length > 1 && (
        <select
          className="settings-input" aria-label="Refining location" value={location ?? ''}
          onChange={(e) => setPick({ typeId, name: e.target.value || null })} style={{ maxWidth: 160, marginBottom: 6 }}
        >
          <option value="">Default location</option>
          {saved.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      )}

      {!!basis.implant_options?.length && (
        <select
          className="settings-input" aria-label="Refining implant" value={implant}
          onChange={(e) => setImplant(e.target.value)} style={{ display: 'block', maxWidth: 220, marginBottom: 6 }}
        >
          <option value="">Implant: the refiner&apos;s own</option>
          <option value="0">No implant</option>
          {basis.implant_options.map((o) => <option key={o.id} value={o.id}>{o.name} (+{o.pct}%)</option>)}
        </select>
      )}

      {known ? (
        <>
          <div style={{ color: 'var(--color-text-secondary)', fontSize: 11, marginBottom: 6 }}>
            {basis.facility?.name || basis.facility?.kind === 'npc' ? `${basis.facility?.name || 'NPC station'}` : 'Your structure'}
            {basis.rig_used ? ` · ${basis.rig_used}` : ''}
            {basis.refiner ? ` · skills of ${basis.refiner}` : ''}
            {basis.skills_used ? ` · ${Object.entries(basis.skills_used).map(([k, v]) => `${k.replace('ore_or_ice_skill', 'Ore/ice skill')} ${v}`).join(', ')}` : ''}
            {basis.implant_pct ? ` · +${basis.implant_pct}% implant` : ''}
          </div>
          {basis.note && <div style={{ fontSize: 11, color: 'var(--color-text-tertiary)', marginBottom: 6 }}>{basis.note}</div>}
          {basis.assumed_facility && (
            <div style={{ marginBottom: 6 }}>
              <div style={{ color: 'var(--color-warning)' }}>No refining location is saved, so this assumes a 50% NPC station.</div>
              <button type="button" className="btn" style={{ marginTop: 6 }} onClick={onOpenSetup}>Open Refining Setup</button>
            </div>
          )}
        </>
      ) : (
        <div style={{ marginBottom: 6 }}>
          <div style={{ color: 'var(--color-warning, #ffb74d)' }}>
            {basis.message ?? 'No refining yield yet.'}
          </div>
          <button type="button" className="btn" style={{ marginTop: 6 }} onClick={onOpenSetup}>Open Refining Setup</button>
          <div style={{ fontSize: 11, color: 'var(--color-text-tertiary)', marginTop: 6 }}>Below: the 50% figures for a character with no refining skills, not yours.</div>
        </div>
      )}

      <div style={{ fontSize: 11, color: 'var(--color-text-secondary)', marginBottom: 4 }}>
        {known ? 'You get' : 'At 50%, one batch gives'} from {fmt(r.per_batch_of_units, 0)} unit{r.per_batch_of_units === 1 ? '' : 's'}:
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <tbody>
          {r.outputs.map((o) => (
            <tr key={o.name}>
              <td style={{ padding: '1px 0' }}>{o.name}</td>
              <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{fmt(o.quantity)}</td>
              <td style={{ textAlign: 'right', color: 'var(--color-text-tertiary)', width: 90, fontVariantNumeric: 'tabular-nums' }}>{o.m3_total != null ? `${fmt(o.m3_total)} m³` : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {data.advice && <div style={{ marginTop: 6, fontSize: 11, color: 'var(--color-text-secondary)' }}>{data.advice}</div>}
    </CollapseBox>
  );
};

export default RefiningPanel;
