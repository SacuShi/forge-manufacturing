import { useState, type FC } from 'react';
import type { BreakdownMaterial } from '../types';
import { INVENTION_DECRYPTORS } from '../types';
import { useMaterialBreakdown, type ChainContext } from '../hooks/useMaterialBreakdown';
import { formatISKDisplay as formatISK } from '../utils/format';
import { itemIconUrl } from '../utils/icons';
import { onActivateKey } from '../utils/a11y';
import { BuildToggle } from './BuildToggle';
import PlanButton from './PlanButton';

interface ChainTreeProps {
  /** The product whose blueprint materials we expand (one level). */
  parentTypeId:    number;
  /** How many of it are needed (default: one run). */
  units?:          number | undefined;
  chain:           ChainContext;
  /** Nesting depth — drives indentation (1 = first sub-level). */
  depth:           number;
  onSelectItem:    (typeId: number, name: string) => void;
}

/** Lazily fetches + renders one level of sub-materials beneath a chain node. */
export const ChainTree: FC<ChainTreeProps> = ({ parentTypeId, units, chain, depth, onSelectItem }) => {
  const { data, loading, error } = useMaterialBreakdown(parentTypeId, chain, units ? { units } : {});

  const indent = 8 + depth * 12;

  if (error === 'login') {
    return <div className="chain-sub-note" style={{ paddingLeft: indent }}>· log in to see the chain</div>;
  }
  if (loading && !data) {
    return <div className="chain-sub-note" style={{ paddingLeft: indent }}>· loading chain…</div>;
  }
  if (error && !data) {
    return <div className="chain-sub-note" style={{ paddingLeft: indent, color: 'var(--color-danger)' }}>· chain unavailable</div>;
  }
  if (!data || !data.materials.length) {
    return <div className="chain-sub-note" style={{ paddingLeft: indent }}>· no further breakdown</div>;
  }

  return (
    <>
      {data.materials.map(m => (
        <ChainRow
          key={m.materialId}
          mat={m}
          chain={chain}
          depth={depth}
          onSelectItem={onSelectItem}
        />
      ))}
    </>
  );
};

interface ChainRowProps {
  mat:             BreakdownMaterial;
  chain:           ChainContext;
  depth:           number;
  onSelectItem:    (typeId: number, name: string) => void;
}

/** One sub-material row inside the chain tree; expandable if it is itself producible. */
const ChainRow: FC<ChainRowProps> = ({ mat, chain, depth, onSelectItem }) => {
  const [open, setOpen] = useState(false);
  const isReaction = mat.activityId === 9;
  const indent     = 8 + depth * 12;

  return (
    <>
      <div
        className="chain-row"
        style={{ paddingLeft: indent }}
        role="button"
        tabIndex={0}
        title={`Open ${mat.name} in market view`}
        onClick={() => onSelectItem(mat.materialId, mat.name)}
        onKeyDown={onActivateKey(() => onSelectItem(mat.materialId, mat.name))}
      >
        {/* Expand toggle (only when producible) */}
        {mat.canManufacture ? (
          <button type="button"
            className="btn-reset chain-toggle"
            title={open ? 'Collapse' : `Expand ${isReaction ? 'reaction' : 'build'} chain`}
            onClick={(e) => { e.stopPropagation(); setOpen(o => !o); }}
            style={{
              color: isReaction ? 'var(--color-reaction)' : 'var(--color-accent-primary)',
              cursor: 'pointer', width: 12, flexShrink: 0, fontSize: 10,
            }}
          >
            {open ? '▾' : '▸'}
          </button>
        ) : (
          <span style={{ width: 12, flexShrink: 0 }} />
        )}

        <img
          src={itemIconUrl(mat.materialId)}
          alt="" width={14} height={14} crossOrigin="anonymous"
          onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = 'hidden'; }}
          style={{ flexShrink: 0, opacity: 0.85 }}
        />

        <span className="chain-name" style={{ flex: 1 }}>
          {mat.name}
          {mat.canManufacture && (
            <span style={{
              marginLeft: 4, fontSize: 8,
              color: isReaction ? 'var(--color-reaction)' : (mat.blueprintOwned ? 'var(--color-owned-bp)' : 'var(--color-accent-primary)'),
            }}>
              {isReaction ? '⚗ react' : (mat.blueprintOwned ? '⛓ owned' : '⛓ build')}
            </span>
          )}
          {mat.piTier && (
            <span style={{ marginLeft: 4, fontSize: 8, color: 'var(--color-reaction)' }}>PI·P{mat.piTier}</span>
          )}
          <PlanButton typeId={mat.materialId} name={mat.name} />
        </span>

        <span className="chain-qty" style={{ fontSize: 9, color: 'var(--color-text-tertiary)', flexShrink: 0 }}>
          ×{mat.quantity.toLocaleString()}
        </span>

        {/* Build-vs-buy verdict — the core chain insight */}
        <span style={{ fontSize: 9, flexShrink: 0, marginLeft: 4, textAlign: 'right' }}>
          {(mat.priceScope === 'jita' || mat.priceScope === 'mixed' || mat.priceScope === 'history' || mat.priceScope === 'none') && (
            <span className="price-source-hist" title={mat.priceScope === 'mixed' ? 'The hub lists only some — the rest is priced at Jita.'
              : mat.priceScope === 'jita'
              ? 'None for sale at this hub — the buy price is Jita\'s current lowest sell (imported).'
              : mat.priceScope === 'history' ? 'No sell orders at this hub or Jita — the 30-day average.' : 'No price available.'}>
              {mat.priceScope === 'jita' || mat.priceScope === 'mixed' ? 'J' : mat.priceScope === 'history' ? '~' : '?'}
            </span>
          )}
          {mat.build != null || mat.canManufacture ? (
            <>
              <span style={{
                color: mat.recommendation === 'buy' ? 'var(--color-success)' : 'var(--color-text-tertiary)',
                fontWeight: mat.recommendation === 'buy' ? 700 : 400,
              }}>
                {mat.buy != null ? formatISK(mat.buy) : '—'}
              </span>
              <span style={{ color: 'var(--color-text-tertiary)', opacity: 0.5 }}> / </span>
              <span style={{
                color: mat.recommendation === 'build' ? 'var(--color-success)' : 'var(--color-text-tertiary)',
                fontWeight: mat.recommendation === 'build' ? 700 : 400,
              }}>
                {mat.build != null ? formatISK(mat.build) : '—'}
              </span>
            </>
          ) : (
            <span style={{ color: 'var(--color-text-tertiary)' }}>{mat.buy != null ? formatISK(mat.buy) : '—'}</span>
          )}
        </span>
      </div>

      {mat.canManufacture && (
        <div className="build-line chain-build-line" style={{ paddingLeft: indent + 31 }}>
          <BuildToggle typeId={mat.materialId} name={mat.name} owned={mat.blueprintOwned}
            buy={mat.buy} build={mat.build} qty={mat.quantity} />
        </div>
      )}

      {open && mat.canManufacture && (
        <ChainTree
          parentTypeId={mat.materialId}
          units={mat.quantity}
          chain={chain}
          depth={depth + 1}
          onSelectItem={onSelectItem}
        />
      )}
    </>
  );
};

// ── DecryptorSelect ───────────────────────────────────────────────────────────

interface DecryptorSelectProps {
  /** The currently selected decryptor type (use 'none' when no decryptor is active). */
  value: string;
  /** Called with the raw select value; callers map 'none' → null as needed. */
  onChange: (val: string) => void;
}

/** Controlled <select> listing all invention decryptors (including "none"). */
export function DecryptorSelect({ value, onChange }: DecryptorSelectProps) {
  return (
    <select
      value={value}
      onChange={e => onChange(e.target.value)}
      style={{
        fontSize: 10,
        background: 'var(--color-bg-elevated)',
        color: '#ff9800',
        border: '0.5px solid rgba(255,152,0,0.4)',
        borderRadius: 'var(--radius-sm)',
        padding: '2px 4px',
        cursor: 'pointer',
      }}
    >
      {INVENTION_DECRYPTORS.map(d => (
        <option key={d.type} value={d.type}>{d.name}</option>
      ))}
    </select>
  );
}
