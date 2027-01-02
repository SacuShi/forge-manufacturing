import { useEffect, useMemo, useRef, useState, type FC } from 'react';
import { apiGet } from '../api/client';
import { MARKETS } from '../data/markets';
import { useBuildChoices } from '../hooks/useBuildChoices';
import { useMaterialBreakdown, type ChainContext } from '../hooks/useMaterialBreakdown';
import { useShoppingList } from '../hooks/useShoppingList';
import type { ComponentCatalogue, ComponentItem, EsiAsset, EsiBlueprint } from '../types';
import { formatISKDisplay as formatISK } from '../utils/format';
import { itemIconUrl } from '../utils/icons';
import { BuildToggle } from './BuildToggle';
import { ChainTree } from './ChainTree';
import ShoppingListPanel from './ShoppingListPanel';

const FILTERS = ['All', 'In stock', 'Not in stock', 'Own blueprint'] as const;
const SORTS = ['Name A–Z', 'Most in stock'] as const;

interface Props {
  blueprints:   EsiBlueprint[];
  /** What the loaded characters hold, for the In stock column. */
  assets:       EsiAsset[];
  /** Hubs and the login True Profit uses, for chain figures. */
  chain:        ChainContext;
  /** The signed-in pilot, whose assets are the stock on the shopping list. */
  token:        string | null;
  onSelectItem: (typeId: number, name: string) => void;
  /** A component an ↗ arrow asked for; `n` rises with each ask. */
  focus?:       { typeId: number; n: number } | null;
}

/** Components: search them, open any chain, and type how many you want to build a shopping list. */
const ComponentsTabView: FC<Props> = ({ blueprints, assets, chain, token, onSelectItem, focus }) => {
  const [catalogue, setCatalogue] = useState<ComponentCatalogue | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(new Set());
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('All');
  const [sort, setSort] = useState<(typeof SORTS)[number]>('Name A–Z');
  // Chains and list both use the signed-in pilot, whose blueprints and stock the server holds.
  const own: ChainContext = { ...chain, token };
  const list = useShoppingList(own);

  useEffect(() => {
    apiGet<ComponentCatalogue>('/api/components').then(setCatalogue).catch(() => setFailed(true));
  }, []);

  const held = useMemo(() => new Set(blueprints.map((b) => b.type_id)), [blueprints]);
  const all = useMemo(() => catalogue?.groups.flatMap((g) => g.items) ?? [], [catalogue]);
  const names = useMemo(() => new Map(all.map((i) => [i.typeId, i.name])), [all]);
  const query = search.trim().toLowerCase();
  const stock = useMemo(() => {
    const totals = new Map<number, number>();
    for (const a of assets) totals.set(a.type_id, (totals.get(a.type_id) ?? 0) + a.quantity);
    return totals;
  }, [assets]);
  const have = (i: ComponentItem) => stock.get(i.typeId) ?? 0;
  const passes = (i: ComponentItem) => (filter === 'In stock' ? have(i) > 0
    : filter === 'Not in stock' ? have(i) === 0
    : filter === 'Own blueprint' ? held.has(i.blueprintId) : true);
  // The catalogue arrives by name, so only the stock sort reorders.
  const matches = (items: ComponentItem[]) => {
    const found = items.filter((i) => passes(i) && i.name.toLowerCase().includes(query));
    return sort === 'Most in stock' ? found.sort((a, b) => have(b) - have(a)) : found;
  };

  // Show the asked-for component once: clear the search and filter, and open its group.
  const [seen, setSeen] = useState(0);
  const target = focus ? all.find((i) => i.typeId === focus.typeId) : undefined;
  if (focus && target && focus.n !== seen) {
    setSeen(focus.n);
    setSearch('');
    setFilter('All');
    const group = catalogue?.groups.find((g) => g.items.includes(target));
    if (group) setOpenGroups((s) => new Set(s).add(group.label));
  }

  const toggleGroup = (label: string) => setOpenGroups((s) => {
    const next = new Set(s);
    if (!next.delete(label)) next.add(label);
    return next;
  });

  return (
    <div className="main-panel comp-panel">
      <div className="content-header">
        <h1 className="content-title">Components</h1>
        {catalogue && (
          <span className="content-meta" aria-live="polite">
            {all.length} items · {all.filter((i) => have(i) > 0).length} in stock
          </span>
        )}
      </div>
      <div className="filter-row comp-filters">
        <input type="search" className="filter-input comp-search" placeholder="Search components…" aria-label="Search components"
          value={search} onChange={(e) => setSearch(e.target.value)} />
        <Pills label="Show" options={FILTERS} value={filter} onPick={setFilter} />
      </div>
      <div className="filter-row comp-filters">
        <span className="filter-label">Sort</span>
        <Pills label="Sort" options={SORTS} value={sort} onPick={setSort} />
      </div>
      <div className="comp-layout">
        <div className="comp-list">
          {failed && <p className="shop-note">The component list couldn't be loaded.</p>}
          {!failed && !catalogue && <p className="shop-note">Loading components…</p>}
          {catalogue && (
            <div className="comp-head" aria-hidden="true">
              <span className="comp-head-name">Component</span>
              <span className="comp-stock">In stock</span>
              <span className="comp-head-source">Source</span>
              <span className="comp-head-want">Want</span>
            </div>
          )}
          {catalogue?.groups.map((g) => {
            const items = matches(g.items);
            if (items.length === 0) return null;
            const heldOpen = query !== '' || filter !== 'All';   // a search or filter shows every match
            const open = heldOpen || openGroups.has(g.label);
            return (
              <section key={g.label} aria-label={g.label}>
                <button type="button" className={`btn-reset comp-group-title${heldOpen ? '' : ' comp-group-toggle'}`} aria-expanded={open}
                  disabled={heldOpen} onClick={() => toggleGroup(g.label)}>
                  {open ? '▾' : '▸'} {g.label} ({items.length})
                </button>
                {open && items.map((item) => (
                  <ComponentRow key={item.typeId} item={item} owned={held.has(item.blueprintId)} stock={have(item)}
                    focus={focus && focus.typeId === item.typeId ? focus.n : 0} units={list.qty[item.typeId]}
                    onUnits={(n) => list.setQty(item.typeId, n)} chain={own} onSelectItem={onSelectItem} />
                ))}
              </section>
            );
          })}
        </div>
        <ShoppingListPanel list={list} nameOf={(id) => names.get(id) ?? `Item ${id}`}
          hubName={MARKETS.find((m) => m.id === chain.materialRegionId)?.name ?? 'the buy hub'} />
      </div>
    </div>
  );
};

interface RowProps {
  item:         ComponentItem;
  owned:        boolean;
  stock:        number;
  units:        number | undefined;
  onUnits:      (n: number) => void;
  chain:        ChainContext;
  onSelectItem: (typeId: number, name: string) => void;
  /** Above 0 when an arrow asked for this row. */
  focus:        number;
}

const ComponentRow: FC<RowProps> = ({ item, owned, stock, units, onUnits, chain, onSelectItem, focus }) => {
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState(0);
  if (focus && focus !== asked) { setAsked(focus); setOpen(true); }
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => { if (focus) row.current?.scrollIntoView?.({ block: 'start' }); }, [focus]);
  return (
    <div className="comp-item" ref={row} role="group" aria-label={item.name}>
      <div className="comp-row">
        <button type="button" className="btn-reset comp-arrow" aria-expanded={open}
          title={open ? 'Close the chain' : `Show the production chain of ${item.name}`} onClick={() => setOpen((o) => !o)}>
          {open ? '▾' : '▸'}
        </button>
        <img src={itemIconUrl(item.typeId)} alt="" width={16} height={16} crossOrigin="anonymous"
          onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />
        <button type="button" className="btn-reset comp-name" title={`Open ${item.name} in the info panel`}
          onClick={() => onSelectItem(item.typeId, item.name)}>
          {item.name}
        </button>
        {owned && <span className="badge badge-bpo" title="You hold a blueprint for this">Blueprint</span>}
        <span className={`comp-stock num${stock ? ' comp-have' : ''}`} title={stock ? 'In stock' : 'None in stock'}>
          {stock ? stock.toLocaleString() : '—'}
        </span>
        <BuildToggle typeId={item.typeId} name={item.name} owned={owned} />
        <input type="number" className="comp-qty" min={0} step={1} placeholder="0" value={units ?? ''}
          aria-label={`Quantity of ${item.name}`} title="How many you want: this puts it on the shopping list"
          onChange={(e) => onUnits(Number(e.target.value) || 0)} />
      </div>
      {open && <OpenChain item={item} units={units} chain={chain} onSelectItem={onSelectItem} />}
    </div>
  );
};

/** One row of Market Opportunities-style pills, one of them on. */
function Pills<T extends string>({ label, options, value, onPick }: { label: string; options: readonly T[]; value: T; onPick: (v: T) => void }) {
  return (
    <div className="comp-pills" role="toolbar" aria-label={label}>
      {options.map((o) => (
        <button key={o} type="button" className={`pill-filter${value === o ? ' active' : ''}`} aria-pressed={value === o}
          onClick={() => onPick(o)}>
          {o}
        </button>
      ))}
    </div>
  );
}

/** The chain under an open component: for the quantity typed, or one run of it. */
const OpenChain: FC<Pick<RowProps, 'item' | 'units' | 'chain' | 'onSelectItem'>> = ({ item, units, chain, onSelectItem }) => {
  const { data } = useMaterialBreakdown(item.typeId, chain, units ? { units } : {});
  const { has } = useBuildChoices();
  const money = (n: number | null | undefined) => (n == null ? '—' : formatISK(n));
  return (
    <div className="comp-chain">
      {data?.self && (
        <div className="chain-sub-note" title="Before hauling, with your ME, structure and Buy/Build choices.">
          {data.units?.toLocaleString()} units: buy {money(data.self.buy)} · build {money(data.self.build)}
          {has(item.typeId) ? ' (set to Build)' : ''}
        </div>
      )}
      <ChainTree parentTypeId={item.typeId} units={units} chain={chain} depth={1} onSelectItem={onSelectItem} />
    </div>
  );
};

export default ComponentsTabView;
