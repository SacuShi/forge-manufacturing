/**
 * "Your costs" on the One-Time Setup page: the four rates that come off every build, for the saved setup.
 */

import { useEffect, useState, type FC } from 'react';
import { apiGet } from '../api/client';
import type { IndustrySettings, Market } from '../types';

interface FeeRates {
  broker_fee_rate:      number;
  transaction_tax_rate: number;
  sci:                  number;
  facility_tax:         number;
  setup_configured:     boolean;
}

interface SetupCostsProps {
  token:      string | null;
  sellMarket: Market;
  /** The saved setup: the rates are fetched again after every save. */
  saved:      IndustrySettings | null;
}

const pct = (rate: number) => `${Math.round(rate * 10000) / 100}%`;

const SetupCosts: FC<SetupCostsProps> = ({ token, sellMarket, saved }) => {
  const [rates, setRates] = useState<FeeRates | null>(null);

  useEffect(() => {
    if (!token) return;
    let ignore = false;
    apiGet<FeeRates>(`/api/character-fee-rates?sellRegionId=${sellMarket.id}`, token)
      .then((r) => { if (!ignore) setRates(r); })
      .catch(() => { if (!ignore) setRates(null); });
    return () => { ignore = true; };
  }, [token, sellMarket.id, saved]);

  if (!rates?.setup_configured) return null;

  const items = [
    { label: 'Broker fee',      value: pct(rates.broker_fee_rate),      note: `when you list at ${sellMarket.name}` },
    { label: 'Sales tax',       value: pct(rates.transaction_tax_rate), note: 'when it sells' },
    { label: 'System job cost', value: pct(rates.sci),                  note: `${saved?.system_name ?? 'your system'} cost index` },
    { label: 'Facility tax',    value: pct(rates.facility_tax),         note: 'where you build' },
  ];

  return (
    <section className="setup-costs" aria-label="Your costs">
      {items.map((i) => (
        <div key={i.label} className="setup-cost">
          <span className="setup-cost-label">{i.label}</span>
          <strong className="setup-cost-value">{i.value}</strong>
          <span className="setup-cost-note">{i.note}</span>
        </div>
      ))}
    </section>
  );
};

export default SetupCosts;
