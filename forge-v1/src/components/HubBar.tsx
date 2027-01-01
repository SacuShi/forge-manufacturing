/**
 * The Buy → Build → Sell strip at the top of every page whose figures depend on the trade hubs.
 * It replaces the two selectors that used to sit in the header; the choice is shared by all pages.
 */

import type { FC } from 'react';
import type { Market } from '../types';
import { MarketSelector } from './MarketSelector';

/**
 * What each page sells, whether its figures also include buying materials, and whether its rows can show
 * Make / Buy labels ("use in further manufacturing"). Pages not listed show no strip.
 */
const PAGES: Record<string, { sells: string | null; buys: boolean; canUse?: boolean }> = {
  market:     { sells: 'finished items',   buys: true, canUse: true },
  blueprints: { sells: 'finished items',   buys: true, canUse: true },
  queue:      { sells: 'finished items',   buys: true  },
  research:   { sells: 'invented items',   buys: false },
  corp:       { sells: 'corp-built items', buys: false },
  lpstore:    { sells: 'LP store items',   buys: false },
  components: { sells: null,               buys: true  },
};

interface HubBarProps {
  activeTab:      string;
  sourceMarket:   Market;
  sellMarket:     Market;
  loading:        boolean;
  canDockKeestar: boolean;
  mfgSystemName:  string | null;
  /** This page is in "use in further manufacturing" mode */
  using:          boolean;
  onUsingChange:  (using: boolean) => void;
  onSourceChange: (market: Market) => void;
  onSellChange:   (market: Market) => void;
  onOpenSetup:    () => void;
}

const HubBar: FC<HubBarProps> = ({
  activeTab, sourceMarket, sellMarket, loading, canDockKeestar, mfgSystemName, using, onUsingChange,
  onSourceChange, onSellChange, onOpenSetup,
}) => {
  const page = PAGES[activeTab];
  if (!page) return null;
  const useMode = !!page.canUse && using;
  const sellLabel = useMode ? 'Compare with prices at' : `Sell ${page.sells} at`;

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
          {page.sells && <span className="hub-arrow" aria-hidden="true">→</span>}
        </>
      )}
      {page.sells && (
        <div className="hub-step" title="Prices come from this hub's lowest sell orders">
          {page.canUse && (
            <div className="hub-switch" role="group" aria-label={`What you do with ${page.sells}`}>
              <button type="button" className={`pill-filter${useMode ? '' : ' active'}`} aria-pressed={!useMode}
                onClick={() => onUsingChange(false)}>Sell</button>
              <button type="button" className={`pill-filter${useMode ? ' active' : ''}`} aria-pressed={useMode}
                onClick={() => onUsingChange(true)}>Use in further manufacturing</button>
            </div>
          )}
          <span className="hub-step-label">{sellLabel}</span>
          <MarketSelector
            ariaLabel={sellLabel}
            selectedMarket={sellMarket}
            onMarketChange={onSellChange}
            loading={loading}
            hideKeestar={!canDockKeestar}
          />
        </div>
      )}
    </div>
  );
};

export default HubBar;
