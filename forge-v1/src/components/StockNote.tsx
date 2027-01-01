import type { FC } from 'react';
import { useStockChoices } from '../hooks/useStockChoices';

/** Says so when figures here leave out stock you own, because of the choice made on the Components page. */
const StockNote: FC<{ typeIds: readonly number[] }> = ({ typeIds }) => {
  const { useStock, uses } = useStockChoices();
  if (useStock && typeIds.every(uses)) return null;
  return (
    <div className="chain-sub-note" role="note">
      Your stock is ignored{useStock ? ' for some materials' : ''}. Change this on the Components page.
    </div>
  );
};

export default StockNote;
