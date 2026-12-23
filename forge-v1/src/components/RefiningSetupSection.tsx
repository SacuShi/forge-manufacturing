/**
 * The "Refining" part of ⚙ One-Time Setup: where you refine (an NPC station or your own Upwell structure, its system and rigs),
 * up to 5 saved locations with one marked as the default, and which of your characters does the refining. FORGE and the AI
 * advisor use exactly this, plus that character's skills, for every refining figure — nothing is assumed when it is empty.
 * Rig names, values and sizes come from CCP's data via /api/refining-setup; nothing is hand-typed here.
 */
import { useEffect, useState, type FC } from 'react';
import { apiGet, apiPost } from '../api/client';
import type { RefiningFacility, RefiningSetupResponse, SystemSearchResult } from '../types';
import type { CharacterSkillData } from '../data/haulProviders';
import SystemSearchBox from './SystemSearchBox';

const CLASS_LABEL = { asteroid: 'ore', ice: 'ice', moon: 'moon ore' } as const;
const fmtNum = (n: number) => String(Math.round(n * 100) / 100);
const secClassOf = (s: number | null | undefined): 'hi' | 'low' | 'null' | null =>
  typeof s !== 'number' ? null : s >= 0.45 ? 'hi' : s > 0 ? 'low' : 'null';

const blankNpc = (): RefiningFacility => ({ kind: 'npc', name: '', plant_pct: 50, tax_pct: 0, system_id: null, system_name: null });
const blankStructure = (): RefiningFacility => ({ kind: 'structure', name: '', structure_type_id: undefined, rig_ids: [], tax_pct: 0, system_id: null, system_name: null });

interface Props { token: string | null; characters: CharacterSkillData[] }

const RefiningSetupSection: FC<Props> = ({ token, characters }) => {
  const [data, setData] = useState<RefiningSetupResponse | null>(null);
  const [facilities, setFacilities] = useState<RefiningFacility[]>([]);
  const [defaultIndex, setDefaultIndex] = useState(0);
  const [refinerId, setRefinerId] = useState<number | null>(null);
  const [open, setOpen] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    apiGet<RefiningSetupResponse>('/api/refining-setup', token)
      .then((r) => {
        if (cancelled) return;
        setData(r); setFacilities(r.facilities); setDefaultIndex(r.default_index);
        setRefinerId(r.refiner_character_id);
      })
      .catch(() => { if (!cancelled) setLoadError('Could not load your refining setup.'); });
    return () => { cancelled = true; };
  }, [token]);

  if (loadError) return <div className="settings-section" id="settings-refining"><div className="settings-warn">{loadError}</div></div>;
  if (!data) return null;

  const update = (i: number, patch: Partial<RefiningFacility>) => {
    setStatus(null);
    setFacilities((list) => list.map((f, k) => (k === i ? { ...f, ...patch } : f)));
  };
  const remove = (i: number) => {
    setStatus(null);
    setFacilities((list) => list.filter((_, k) => k !== i));
    setDefaultIndex((d) => (i < d ? d - 1 : i === d ? 0 : d));
  };
  const add = (kind: 'npc' | 'structure') => {
    setStatus(null);
    setFacilities((list) => [...list, kind === 'npc' ? blankNpc() : blankStructure()]);
  };

  const problem = (f: RefiningFacility): string | null => {
    if (f.kind === 'npc') return f.plant_pct == null || f.plant_pct < 30 || f.plant_pct > 50 ? 'Plant efficiency must be 30–50%.' : null;
    return f.structure_type_id ? null : 'Pick the structure type.';
  };
  const firstProblem = facilities.map(problem).find(Boolean) ?? null;

  const chosenRefiner = refinerId ?? characters[0]?.characterId ?? null;
  const save = async () => {
    if (!token || firstProblem) return;
    setSaving(true); setStatus(null);
    try {
      const refiner = characters.find((c) => c.characterId === chosenRefiner);
      const saved = await apiPost<RefiningSetupResponse & { ok: boolean }>('/api/refining-setup', {
        facilities: facilities.map((f) => ({ ...f, system_security: undefined })),
        default_index: defaultIndex,
        refiner_character_id: refiner?.characterId ?? null,
        refiner_name: refiner?.name ?? null,
      }, token);
      setFacilities((prev) => saved.facilities.map((s, k) => ({ ...s, system_security: prev[k]?.system_security ?? null })));
      setDefaultIndex(saved.default_index);
      setRefinerId(saved.refiner_character_id);
      setStatus({ ok: true, text: saved.facilities.length === facilities.length ? 'Saved.' : 'Saved — some entries the game does not allow were removed.' });
    } catch {
      setStatus({ ok: false, text: 'Could not save. Try again.' });
    } finally { setSaving(false); }
  };

  const structureList = Object.entries(data.structures).map(([id, s]) => ({ id: Number(id), ...s }));

  return (
    <div className="settings-section" id="settings-refining">
      <div className="settings-label">
        <button
          type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
          style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', background: 'none', border: 'none',
                   padding: 0, font: 'inherit', color: 'inherit', textTransform: 'inherit', letterSpacing: 'inherit' }}
        >
          <span style={{ fontSize: '0.8em' }}>{open ? '▼' : '▶'}</span>
          Refining{' '}
          <span className="settings-label-sub">
            {facilities.length === 0 ? '(set up where you refine — until then FORGE shows no refining yield)' : `— ${facilities.length} location${facilities.length > 1 ? 's' : ''}`}
          </span>
        </button>
      </div>
      {open && (
        <>
          <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginBottom: 8 }}>
            Your refining yield depends on the facility and on the refiner&apos;s skills, so FORGE and the AI advisor use only what you set here. Nothing is assumed.
          </div>

          <div className="settings-label">Refiner character <span className="settings-label-sub">(whose skills and implant are used)</span></div>
          <select
            className="settings-input" value={chosenRefiner ?? ''} aria-label="Refiner character"
            onChange={(e) => { setStatus(null); setRefinerId(Number(e.target.value) || null); }}
          >
            {characters.map((c) => <option key={c.characterId} value={c.characterId}>{c.name}</option>)}
          </select>
          {characters.length <= 1 && (
            <div style={{ fontSize: 11, color: 'var(--color-text-tertiary)' }}>Add your other characters in FORGE to choose one of them as the refiner.</div>
          )}

          {facilities.map((f, i) => {
            const st = f.structure_type_id ? data.structures[String(f.structure_type_id)] : undefined;
            const sc = secClassOf(f.system_security);
            const rigsForSize = Object.entries(data.rigs).filter(([, r]) => st && r.size === st.size).map(([id, r]) => ({ id: Number(id), ...r }))
              .sort((a, b) => a.name.localeCompare(b.name));
            const selected = f.rig_ids ?? [];
            const selectedGroups = new Set(selected.map((id) => data.rigs[String(id)]?.group));
            const prob = problem(f);
            return (
              <div key={i} className="settings-section" style={{ marginTop: 10, border: '1px solid var(--color-border)', borderRadius: 6, padding: 10 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <input
                    className="settings-input" style={{ flex: '1 1 160px' }} placeholder={`Name (e.g. ${f.kind === 'npc' ? 'Jita 4-4' : 'My Tatara'})`}
                    value={f.name} maxLength={60} aria-label={`Location ${i + 1} name`} onChange={(e) => update(i, { name: e.target.value })}
                  />
                  <label style={{ display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer', fontSize: 12 }}>
                    <input type="radio" name="refining_default" checked={defaultIndex === i} onChange={() => { setStatus(null); setDefaultIndex(i); }} />
                    Default
                  </label>
                  <button type="button" className="btn" onClick={() => remove(i)} aria-label={`Remove location ${i + 1}`}>Remove</button>
                </div>

                {f.kind === 'npc' ? (
                  <div style={{ marginTop: 8 }}>
                    <div className="settings-label">NPC station — reprocessing plant efficiency</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <input
                        type="number" className="settings-input settings-input-short" min={30} max={50} step={0.5} value={f.plant_pct ?? ''}
                        aria-label="Plant efficiency percentage" onChange={(e) => update(i, { plant_pct: e.target.value === '' ? undefined : parseFloat(e.target.value) })}
                      />
                      <span style={{ color: 'var(--color-text-secondary)', fontSize: 13 }}>%</span>
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--color-text-tertiary)' }}>Shown when you open the station&apos;s reprocessing window (30–50%).</div>
                  </div>
                ) : (
                  <>
                    <div className="settings-label" style={{ marginTop: 8 }}>Structure</div>
                    <div className="structure-grid">
                      {structureList.map((s) => (
                        <label key={s.id} className={`structure-option${f.structure_type_id === s.id ? ' selected' : ''}`}>
                          <input
                            type="radio" name={`refining_structure_${i}`} checked={f.structure_type_id === s.id}
                            onChange={() => {
                              const size = s.size;
                              const keep = (f.rig_ids ?? []).filter((id) => data.rigs[String(id)]?.size === size);
                              update(i, { structure_type_id: s.id, rig_ids: keep });
                            }}
                          />
                          <span className="structure-label">{s.name}</span>
                          <span className="structure-note">{s.bonusPct ? `+${fmtNum(s.bonusPct)}% refining yield` : 'No yield bonus'} · {s.size} rigs</span>
                        </label>
                      ))}
                    </div>

                    <div className="settings-label" style={{ marginTop: 10 }}>System</div>
                    <SystemSearchBox
                      token={token} systemName={f.system_name} label={`Location ${i + 1} system`}
                      onPick={(s: SystemSearchResult | null) => update(i, { system_id: s?.system_id ?? null, system_name: s?.system_name ?? null, system_security: s?.security ?? null })}
                    />
                    {f.system_id
                      ? <div className="settings-resolved">✓ {f.system_name} <span className="settings-id">(ID {f.system_id})</span></div>
                      : <div style={{ fontSize: 11, color: 'var(--color-text-tertiary)' }}>No system picked — a rig&apos;s lowsec/nullsec bonus is then left out of the figure.</div>}

                    {st && (
                      <>
                        <div className="settings-label" style={{ marginTop: 10 }}>
                          Reprocessing rigs <span className="settings-label-sub">({selected.length}/3 selected — one rig per rig type)</span>
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--color-text-tertiary)', marginBottom: 6 }}>
                          Add the rigs fitted to this structure. A rig only helps the ores it is built for.
                          {sc ? ` Values are scaled for this ${sc === 'hi' ? 'highsec' : sc === 'low' ? 'lowsec' : 'nullsec / wormhole'} system.` : ''}
                        </div>
                        <div className="rig-list">
                          {rigsForSize.map((rig) => {
                            const checked = selected.includes(rig.id);
                            const blocked = !checked && (selected.length >= 3 || selectedGroups.has(rig.group));
                            const mult = sc ? rig.sec[sc] : 1;
                            return (
                              <label key={rig.id} className={`rig-item${blocked ? ' rig-item-disabled' : ''}`}>
                                <input
                                  type="checkbox" checked={checked} disabled={blocked}
                                  onChange={() => update(i, { rig_ids: checked ? selected.filter((r) => r !== rig.id) : [...selected, rig.id] })}
                                />
                                <span>{rig.name}
                                  <span style={{ opacity: 0.65 }}> — {rig.classes.map((c) => CLASS_LABEL[c]).join(' / ')} · +{fmtNum(rig.rigPct)}% base{mult !== 1 ? ` · ×${fmtNum(mult)} here` : ''}</span>
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </>
                )}

                <div className="settings-label" style={{ marginTop: 10 }}>Reprocessing tax <span className="settings-label-sub">(set by the owner; for your information)</span></div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input
                    type="number" className="settings-input settings-input-short" min={0} max={10} step={0.1} value={f.tax_pct}
                    aria-label="Reprocessing tax percentage" onChange={(e) => update(i, { tax_pct: Math.min(10, Math.max(0, parseFloat(e.target.value) || 0)) })}
                  />
                  <span style={{ color: 'var(--color-text-secondary)', fontSize: 13 }}>%</span>
                </div>
                {prob && <div className="settings-warn" style={{ marginTop: 6 }}>{prob}</div>}
              </div>
            );
          })}

          <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            {facilities.length < data.max_locations && (
              <>
                <button type="button" className="btn" onClick={() => add('structure')}>+ My structure (Athanor, Tatara…)</button>
                <button type="button" className="btn" onClick={() => add('npc')}>+ NPC station</button>
              </>
            )}
            <button type="button" className="btn btn-primary" onClick={save} disabled={saving || !!firstProblem}>
              {saving ? 'Saving…' : 'Save refining setup'}
            </button>
            {status && <span role="status" style={{ fontSize: 12, color: status.ok ? 'var(--color-success)' : 'var(--color-danger)' }}>{status.text}</span>}
          </div>
        </>
      )}
    </div>
  );
};

export default RefiningSetupSection;
