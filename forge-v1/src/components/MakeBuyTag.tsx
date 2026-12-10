/** The "Make · saves X" / "Buy · saves X" label on a list row. Renders nothing outside "use" mode. */

import { useContext, useEffect, type FC } from 'react';
import { MakeBuyContext, makeBuyKey, type MakeBuyItem } from '../utils/makeBuyContext';
import { fmtISK } from '../data/haulProviders';

const MakeBuyTag: FC<MakeBuyItem> = ({ product_id, blueprint_id, me, te }) => {
  const { active, scope, results, request } = useContext(MakeBuyContext);
  useEffect(() => {
    if (active) request({ product_id, blueprint_id, me, te });
  }, [active, request, product_id, blueprint_id, me, te]);
  if (!active) return null;

  const result = results.get(makeBuyKey(scope, { product_id, blueprint_id, me, te }));
  if (result === undefined) return <span className="makebuy-tag">Comparing…</span>;
  if (result === null) return <span className="makebuy-tag" title="Not enough price data to compare">—</span>;
  return (
    <span
      className={`makebuy-tag makebuy-${result.verdict}`}
      title={`For one run (${result.units.toLocaleString()} units). Click the row for the costs.`}
    >
      {result.verdict === 'make' ? 'Make' : 'Buy'} · saves {fmtISK(result.saves)}
    </span>
  );
};

export default MakeBuyTag;
