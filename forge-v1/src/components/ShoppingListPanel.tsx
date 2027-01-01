import { useRef, useState, type FC } from 'react';
import type { ShoppingList } from '../hooks/useShoppingList';
import { formatISKDisplay as formatISK } from '../utils/format';

const HELP = 'Type a quantity and it is added here. Build lists the ingredients instead of the part. With Use my stock on, what you already own (wherever it sits) is taken off, so you only see what to buy.';

const PAGE = 100;
const isk = (n: number | null) => (n === null ? '—' : formatISK(n));

interface Props {
  list:   ShoppingList;
  nameOf: (typeId: number) => string;
  /** The buying hub, where the first haul starts. */
  hubName: string;
}

/** What to buy for the quantities typed, beside the chain. */
const ShoppingListPanel: FC<Props> = ({ list, nameOf, hubName }) => {
  const [copied, setCopied] = useState(false);
  const [shown, setShown] = useState(PAGE);   // only what is drawn: totals and Copy always cover everything
  const { data, qty, stock } = list;
  const wanted = Object.entries(qty).map(([id, units]) => ({ typeId: Number(id), units }));
  const toBuy = data?.lines.filter((l) => l.toBuy > 0) ?? [];
  const hidden = Math.max(0, wanted.length - shown, (data?.lines.length ?? 0) - shown);

  const copy = () => {
    navigator.clipboard.writeText(toBuy.map((l) => `${l.name} ${l.toBuy}`).join('\n'))
      .then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); })
      .catch(() => {});
  };

  const panel = useRef<HTMLElement>(null);

  return (
    <>
    {wanted.length > 0 && (
      // Only shown where the list sits under the components: sticks to the bottom until you reach the list.
      <button type="button" className="btn shop-bar" onClick={() => panel.current?.scrollIntoView({ behavior: 'smooth' })}>
        <span>Shopping list · {isk(data?.total ?? null)}</span><span>view list ↓</span>
      </button>
    )}
    <aside className="shop-list" ref={panel}>
      <h3 className="shop-title" title={HELP}>Shopping list</h3>
      <div className="shop-stock" role="group" aria-label="Your stock" title={HELP}>
        {[true, false].map((on) => (
          <button type="button" key={String(on)} className={`pill-filter${stock.useStock === on ? ' active' : ''}`}
            aria-pressed={stock.useStock === on} onClick={() => stock.setUseStock(on)}>{on ? 'Use my stock' : 'Buy all'}</button>
        ))}
      </div>

      {wanted.length === 0 && <p className="shop-note">Type a quantity beside a component.</p>}

      {wanted.slice(0, shown).map((w) => (
        <div className="shop-row shop-wanted" key={w.typeId}>
          <span>{nameOf(w.typeId)} ×{w.units.toLocaleString()}</span>
          <button type="button" className="btn-reset shop-remove" aria-label={`Remove ${nameOf(w.typeId)}`}
            title="Take off the list" onClick={() => list.setQty(w.typeId, 0)}>×</button>
        </div>
      ))}

      {list.error === 'login' && <p className="shop-note">Log in to see what to buy.</p>}
      {list.error === 'unavailable' && <p className="shop-note">The list isn't available yet — prices may still be loading.</p>}
      {list.loading && !data && <p className="shop-note">Working out the list…</p>}

      {data && (
        <>
          <div className="shop-sep" />
          {data.lines.slice(0, shown).map((l) => (
            <div className="shop-row" key={l.typeId}
              title={`Need ${l.need.toLocaleString()}${l.have > 0 ? `, ${l.have.toLocaleString()} from your stock` : ''}.`}>
              <span>{l.name} ×{(l.building ?? l.toBuy).toLocaleString()}</span>
              {stock.useStock && !!l.owned && (
                <span className="shop-choice" role="group" aria-label={`Your ${l.name}`}
                  title={`You own ${l.owned.toLocaleString()}. Use them here, or keep them for something else.`}>
                  {[false, true].map((buy) => (
                    <button type="button" key={String(buy)} className={`pill-filter${stock.uses(l.typeId) === buy ? '' : ' active'}`}
                      aria-pressed={stock.uses(l.typeId) !== buy} onClick={() => stock.setBuy(l.typeId, buy)}>
                      {buy ? (l.building === undefined ? 'buy' : 'build all') : 'use mine'}
                    </button>
                  ))}
                </span>
              )}
              <span>{l.building !== undefined ? 'building' : l.toBuy === 0 ? '✓ in stock' : isk(l.cost)}</span>
            </div>
          ))}
          {stock.useStock && stock.buyIds.length > 0 && (
            <button type="button" className="btn-reset shop-note" onClick={stock.clearBuy}>
              {stock.buyIds.length} material{stock.buyIds.length === 1 ? '' : 's'} always bought — reset
            </button>
          )}
          <div className="shop-sep" />
          {!!data.ignoredIds?.length && (
            <p className="shop-note">
              No blueprint held, so listed as Buy: {data.ignoredIds.map((id) => data.lines.find((l) => l.typeId === id)?.name ?? nameOf(id)).join(', ')}.
            </p>
          )}
          {!data.haulRouteKnown && <p className="shop-note">Hauling isn't included: the route couldn't be looked up.</p>}
          {stock.useStock && !data.stockKnown && <p className="shop-note">Your assets aren't loaded, so no stock was taken off. Reload FORGE.</p>}
        </>
      )}

      {hidden > 0 && (
        <div className="shop-more">
          <button type="button" className="btn" onClick={() => setShown((n) => n + PAGE)}>Load next {Math.min(PAGE, hidden)}  ↓</button>
        </div>
      )}

      {wanted.length > 0 && (
        <div className="shop-foot">
          {data && (
            <>
              <div className="shop-sep" />
              <div className="shop-row"><span>Goods</span><span>{isk(data.goods)}</span></div>
              {data.haulingHub !== null && <div className="shop-row"><span>Hauling from {hubName}</span><span>{isk(data.haulingHub)}</span></div>}
              {data.haulingJita !== null && <div className="shop-row"><span>Hauling remainder from Jita</span><span>{isk(data.haulingJita)}</span></div>}
              <div className="shop-row shop-total"><span>Total to buy</span><span>{isk(data.total)}</span></div>
            </>
          )}
          <div className="shop-actions">
            <button type="button" className="btn" disabled={toBuy.length === 0} onClick={copy}>
              {copied ? '✓ Copied' : 'Copy for Multibuy'}
            </button>
            <button type="button" className="btn" onClick={list.clear}>Clear all</button>
          </div>
        </div>
      )}
    </aside>
    </>
  );
};

export default ShoppingListPanel;
