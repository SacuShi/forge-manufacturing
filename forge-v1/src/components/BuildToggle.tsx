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
 * "I build this": every component is BOUGHT unless ticked here. The choice is remembered for this component (not this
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
    : `${hint}Tick to build ${name} yourself: its materials, job fee and build time then count in True Profit and the lists, for every item that uses it. Unticked = buy (hub).`;
  return (
    <label
      className={`build-choice${owned ? '' : ' build-choice-off'}`}
      title={title}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={!owned}
        aria-label={owned ? `Build ${name} yourself instead of buying it` : `${name}: no blueprint, so it is bought`}
        onChange={(e) => choices.set(typeId, e.target.checked)}
      />
      {owned ? (checked ? 'build' : 'buy') : 'no BP'}
    </label>
  );
};
