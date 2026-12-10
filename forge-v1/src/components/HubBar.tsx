/**
 * The Buy → Build → Sell strip at the top of every page whose figures depend on the trade hubs.
 * It replaces the two selectors that used to sit in the header; the choice is shared by all pages.
 */

import type { FC } from 'react';
import type { Market } from '../types';
import { MarketSelector } from './MarketSelector';

/** What each page sells, and whether its figures also include buying materials. Pages not listed show no strip. */
const PAGES: Record<string, { sells: string; buys: boolean }> = {
  market:     { sells: 'finished items',   buys: true  },
  blueprints: { sells: 'finished items',   buys: true  },
  queue:      { sells: 'finished items',   buys: true  },
  research:   { sells: 'invented items',   buys: false },
  corp:       { sells: 'corp-built items', buys: false },
  lpstore:    { sells: 'LP store items',   buys: false },
};

interface HubBarProps {
  activeTab:      string;
  sourceMarket:   Market;
  sellMarket:     Market;
  loading:        boolean;
  canDockKeestar: boolean;
  mfgSystemName:  string | null;
  onSourceChange: (market: Market) => void;
  onSellChange:   (market: Market) => void;
  onOpenSetup:    () => void;
}

const HubBar: FC<HubBarProps> = ({
  activeTab, sourceMarket, sellMarket, loading, canDockKeestar, mfgSystemName,
  onSourceChange, onSellChange, onOpenSetup,
}) => {
  const page = PAGES[activeTab];
  if (!page) return null;

  return (
    <div className="hub-bar">
      {page.buys && (
        <>
          <div className="hub-step" title="Material costs use this hub's lowest sell price">
            <span className="hub-step-label">Buy required materials from</span>
            <MarketSelector
              ariaLabel="Buy required materials from"
              selectedMarket={sourceMarket}
              onMarketChange={onSourceChange}
              hideKeestar={!canDockKeestar}
            />
          </div>
          <span className="hub-arrow" aria-hidden="true">→</span>
          <div className="hub-step">
            <span className="hub-step-label">Build in</span>
            <button type="button" className="hub-link" onClick={onOpenSetup}>
              {mfgSystemName ?? 'Not set'} · change
            </button>
          </div>
          <span className="hub-arrow" aria-hidden="true">→</span>
        </>
      )}
      <div className="hub-step" title="Revenue uses this hub's lowest sell price">
        <span className="hub-step-label">Sell {page.sells} at</span>
        <MarketSelector
          ariaLabel={`Sell ${page.sells} at`}
          selectedMarket={sellMarket}
          onMarketChange={onSellChange}
          loading={loading}
          hideKeestar={!canDockKeestar}
        />
      </div>
    </div>
  );
};

export default HubBar;
