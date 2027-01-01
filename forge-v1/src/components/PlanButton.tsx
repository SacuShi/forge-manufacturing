import type { FC } from 'react';
import { openComponent, useComponentIds } from '../hooks/componentLink';

/** ↗ beside a component part: opens it, with its chain, on the Components page. */
const PlanButton: FC<{ typeId: number; name: string }> = ({ typeId, name }) => {
  if (!useComponentIds().has(typeId)) return null;
  const label = `Open ${name} on the Components page`;
  return (
    <button type="button" className="btn-reset btn-reset-inline mat-badge mat-badge-own plan-link" title={label} aria-label={label}
      onClick={(e) => { e.stopPropagation(); openComponent(typeId); }}
      onKeyDown={(e) => e.stopPropagation()}>
      ↗
    </button>
  );
};

export default PlanButton;
