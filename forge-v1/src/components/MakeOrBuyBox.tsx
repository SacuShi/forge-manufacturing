/** "Make it or buy it?" at the top of the item panel, in "use in further manufacturing" mode. */

import { useContext, type FC } from 'react';
import { MakeBuyContext } from '../utils/makeBuyContext';
import { fmtISK } from '../data/haulProviders';
import type { TrueCostResponse } from '../types';

interface MakeOrBuyBoxProps {
  data:    TrueCostResponse;
  hubName: string;
}

const MakeOrBuyBox: FC<MakeOrBuyBoxProps> = ({ data, hubName }) => {
  const { active } = useContext(MakeBuyContext);
  if (!active) return null;
  const m = data.make_or_buy;
  if (!m) {
    return <div className="makebuy-box">Make or buy: not enough price data to compare yet.</div>;
  }
  const make = m.verdict === 'make';
  const rows = [
    { label: `Building it / ${hubName} price`, make: m.make.goods, buy: m.buy.goods },
    { label: 'Haulage to where you build',     make: m.make.haul,  buy: m.buy.haul },
  ];
  return (
    <section className="makebuy-box" aria-label="Make it or buy it">
      <strong>Make it or buy it?</strong> <span className="makebuy-note">{m.units.toLocaleString()} units</span>
      {m.used_in.length > 0 && <div className="makebuy-note">Used to build: {m.used_in.join(', ')}</div>}
      <table>
        <thead>
          <tr><th scope="col">Cost</th><th scope="col">Make it</th><th scope="col">Buy it</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}><th scope="row">{r.label}</th><td>{fmtISK(r.make)}</td><td>{fmtISK(r.buy)}</td></tr>
          ))}
          <tr className="makebuy-total">
            <th scope="row">Total</th>
            <td className={make ? 'makebuy-make' : undefined}>{fmtISK(m.make.total)}</td>
            <td className={make ? undefined : 'makebuy-make'}>{fmtISK(m.buy.total)}</td>
          </tr>
        </tbody>
      </table>
      <div className={make ? 'makebuy-make' : 'makebuy-buy'}>
        <strong>{make ? 'Make it' : 'Buy it'}: saves {fmtISK(m.saves)} ISK.</strong>
      </div>
      {m.buy.from_jita && <div className="makebuy-note">{hubName} doesn&apos;t stock enough, so some is priced at Jita.</div>}
      {!m.haul_included && <div className="makebuy-note">Haulage is switched off, so it isn&apos;t counted.</div>}
      <div className="makebuy-note">
        Sell it at {hubName} instead: {data.true_profit >= 0 ? 'about ' : 'you would lose about '}
        {fmtISK(Math.abs(data.true_profit))} ISK{data.true_profit >= 0 ? ' profit' : ''} after fees.
      </div>
    </section>
  );
};

export default MakeOrBuyBox;
