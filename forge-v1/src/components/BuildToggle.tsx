import type { FC } from 'react';
import { useBuildChoices } from '../hooks/useBuildChoices';
import { formatISKDisplay as formatISK } from '../utils/format';

interface BuildToggleProps {
  typeId: number;
  name:   string;
  /** You hold a blueprint for it. Without one it can only be bought. */
  owned:  boolean;
  /** Per-unit hint: buying it at the hub vs building one unit (its inputs at the cheaper of buy/build, blueprint ME 0). */
  buy?:   number | null;
  build?: number | null;
}

/**
 * Buy | Build switch: every component is BOUGHT unless switched to Build here. The choice is remembered for this component (not this
 * item) in this browser, and applies to True Profit and the lists for every item that uses it.
 */
export const BuildToggle: FC<BuildToggleProps> = ({ typeId, name, owned, buy, build }) => {
  const choices = useBuildChoices();
  const checked = owned && choices.has(typeId);
  const hint = (buy ?? 0) > 0 || (build ?? 0) > 0
    ? `Per unit: buy at the hub ${(buy ?? 0) > 0 ? formatISK(buy as number) : 'n/a'} · build ${(build ?? 0) > 0 ? formatISK(build as number) : 'n/a'} (blueprint ME 0, its inputs at the cheaper of buying or building). `
    : '';
  const title = !owned
    ? `No blueprint — you don't hold a blueprint for ${name}, so it is bought.`
    : `${hint}Choose Build to make ${name} yourself: its materials, job fee and build time then count in True Profit and the lists, for every item that uses it. Buy (the default) purchases it at the hub.`;
  return (
    <span
      className={`build-switch${owned ? '' : ' build-switch-off'}`}
      role="group"
      aria-label={`${name}: buy or build`}
      title={title}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <button type="button" className="bs-opt bs-buy" aria-pressed={!checked} onClick={() => choices.set(typeId, false)}>
        Buy
      </button>
      <button type="button" className="bs-opt bs-build" aria-pressed={checked} disabled={!owned}
        onClick={() => choices.set(typeId, true)}>
        Build
      </button>
    </span>
  );
};
