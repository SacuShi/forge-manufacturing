import type { FC } from 'react';
import { formatISKDisplay as formatISK, formatBuildTime } from '../utils/format';
import { type TrueCostResponse } from '../types';

interface TrueProfitBoxProps {
  trueCostData: TrueCostResponse;
  /** The selling hub picked on the page */
  hubName:      string;
}

/** The suggested listing price for one item, and on mouseover where it comes from. */
const SellPrice: FC<TrueProfitBoxProps> = ({ trueCostData: d, hubName }) => {
  const units = d.units || 1;
  const price = d.sell_price / units;
  // Sales fees scale with the price; everything else stays as it is.
  const feeRate = d.sell_price > 0 ? d.sales_tax.total / d.sell_price : 0;
  const otherCosts = d.sell_price - d.sales_tax.total - d.true_profit;
  const source = !d.prices_warm ? 'Last stored price (live prices loading)'
    : d.sell_price_scope === 'jita' ? `Jita lowest sell (${hubName} has none listed)`
    : d.sell_price_scope === 'region' ? `Lowest sell in ${hubName}'s region`
    : `Lowest sell order at ${hubName}`;

  return (
    <div className="tp-price">
      <span className="tp-price-label">Suggested sell price{units > 1 ? ' (each)' : ''} <span className="tp-price-help">?</span></span>
      <span className="tp-price-value">{price > 0 ? formatISK(price) : '—'}</span>
      <div className="cost-tooltip tp-price-tip">
        {price > 0 ? (
          <>
            <div className="cost-tooltip-row"><span>{source}</span><span>{formatISK(price)}</span></div>
            <div className="cost-tooltip-row"><span>Units made</span><span>{units.toLocaleString()}</span></div>
            <div className="cost-tooltip-row"><span>Sell revenue</span><span>{formatISK(d.sell_price)}</span></div>
            {feeRate < 1 && (
              <div className="cost-tooltip-row total">
                <span>Break-even price</span><span>about {formatISK(Math.max(0, otherCosts) / (1 - feeRate) / units)}</span>
              </div>
            )}
            <div className="cost-tooltip-setup">
              Matches the cheapest seller now. True Profit already takes off broker fee and sales tax at this price.
            </div>
          </>
        ) : (
          <div>No sell price is known for this item, so none is suggested.</div>
        )}
      </div>
    </div>
  );
};

const TrueProfitBox: FC<TrueProfitBoxProps> = ({ trueCostData, hubName }) => {
  return (
    <>
{(() => {
                  const h = trueCostData.haul_cost;
                  const leg1Active = h.leg1_method !== 'user_defined' || h.leg1_rate > 0 || h.leg1_configured === true;
                  const leg2Active = h.leg2_method !== 'user_defined' || h.leg2_rate > 0 || h.leg2_configured === true;
                  const haulConfigured = leg1Active || leg2Active;
                  // True when every active leg is self-haul (no contracted freight cost)
                  const allSelfHaul =
                    haulConfigured &&
                    (!leg1Active || h.leg1_method === 'self_haul') &&
                    (!leg2Active || h.leg2_method === 'self_haul');
                  // Provider haul is active if any leg uses a contracted/user-rate method
                  const hasProviderHaul =
                    (leg1Active && h.leg1_method !== 'self_haul') ||
                    (leg2Active && h.leg2_method !== 'self_haul');

                  const haulMethodLabel = (
                    method: string,
                    ship: string | null,
                    label: string | null,
                  ): string => {
                    if (method === 'red_frog')   return 'Red Frog';
                    if (method === 'black_frog') return 'Black Frog';
                    if (method === 'pushx')      return 'PushX';
                    if (method === 'self_haul')  return ship ? `Self-haul (${ship})` : 'Self-haul';
                    return label || 'User rate';
                  };

                  return (
                    <div className={`cost-box true-profit${trueCostData.true_profit >= 0 ? ' positive' : ' negative'}`}>
                      <div className="tp-hero-main">
                        <span className="cost-box-label">True Profit (Net)</span>
                        <span className="cost-box-value">
                          {formatISK(trueCostData.true_profit)}
                        </span>
                      </div>
                      <div className="tp-hero-side">
                        <span className="tp-hero-margin">{trueCostData.true_margin.toFixed(1)}% margin</span>
                        {trueCostData.time && trueCostData.time.base_build_seconds > 0 && (
                          <span className="tp-hero-rate">
                            {formatISK(trueCostData.time.isk_per_hour)}/hr over{' '}
                            {formatBuildTime((trueCostData.time.chain_seconds ?? 0) > 0
                              ? (trueCostData.time.total_seconds ?? trueCostData.time.effective_build_seconds)
                              : trueCostData.time.effective_build_seconds)}
                          </span>
                        )}
                      </div>
                      <SellPrice trueCostData={trueCostData} hubName={hubName} />
                      {/* Tooltip — full formula so users can verify the math */}
                      <div className="cost-tooltip">

                        {/* ── Formula rows ─────────────────────────── */}
                        <div className="cost-tooltip-row">
                          <span>Sell Revenue</span>
                          <span>{formatISK(trueCostData.sell_price)}</span>
                        </div>
                        <div className="cost-tooltip-row">
                          <span>− Materials</span>
                          <span style={{ color: 'var(--color-danger)' }}>
                            −{formatISK(trueCostData.total_material_cost)}
                          </span>
                        </div>
                        {trueCostData.setup_configured && (
                          <div className="cost-tooltip-row">
                            <span>− Mfg Fees</span>
                            <span style={{ color: 'var(--color-danger)' }}>
                              −{formatISK(trueCostData.mfg_fees.total)}
                            </span>
                          </div>
                        )}
                        <div className="cost-tooltip-row">
                          <span>− Sales Tax</span>
                          <span style={{ color: 'var(--color-danger)' }}>
                            −{formatISK(trueCostData.sales_tax.total)}
                          </span>
                        </div>

                        {/* Invention overhead */}
                        {trueCostData.invention_cost && (
                          <div className="cost-tooltip-row">
                            <span>− Invention</span>
                            <span style={{ color: 'var(--color-danger)' }}>
                              −{formatISK(trueCostData.invention_cost.total)}
                            </span>
                          </div>
                        )}

                        {/* ── Haulage — always present, detail varies by config ── */}
                        {haulConfigured ? (
                          <>
                            {/* Summary line */}
                            <div className="cost-tooltip-row">
                              <span>− Haulage</span>
                              <span style={{
                                color: h.total > 0
                                  ? 'var(--color-danger)'
                                  : 'var(--color-text-tertiary)',
                              }}>
                                {h.total > 0
                                  ? `−${formatISK(h.total)}`
                                  : allSelfHaul ? '— (self-haul)' : '— (loading)'}
                              </span>
                            </div>
                            {/* Leg 1 — Materials in */}
                            {leg1Active && (
                              <div className="cost-tooltip-sub">
                                {h.leg1_method === 'self_haul'
                                  ? `Materials in: ${haulMethodLabel(h.leg1_method, h.leg1_self_ship, h.leg1_service_label)} — no freight cost`
                                  : `Materials in: ${haulMethodLabel(h.leg1_method, h.leg1_self_ship, h.leg1_service_label)}` +
                                    (h.leg1_cost > 0
                                      ? ` · ${formatISK(h.leg1_cost)}`
                                      : h.leg1_jumps > 0 ? ' · loading…' : ' · same location')
                                }
                              </div>
                            )}
                            {/* Jita import leg — materials the buy hub can't supply */}
                            {(h.import_leg_cost ?? 0) > 0 && (
                              <div className="cost-tooltip-sub">
                                {`Jita import: ${formatISK(h.import_leg_cost ?? 0)} · ${Math.round(h.import_leg_volume_m3 ?? 0).toLocaleString()} m³ · ${h.import_leg_jumps ?? 0} jumps`}
                              </div>
                            )}
                            {h.import_leg_route_known === false && (
                              <div className="cost-tooltip-sub">Jita import: route unknown — freight not included</div>
                            )}
                            {/* Leg 2 — Goods out */}
                            {leg2Active && (
                              <div className="cost-tooltip-sub">
                                {h.leg2_method === 'self_haul'
                                  ? `Goods out: ${haulMethodLabel(h.leg2_method, h.leg2_self_ship, h.leg2_service_label)} — no freight cost`
                                  : `Goods out: ${haulMethodLabel(h.leg2_method, h.leg2_self_ship, h.leg2_service_label)}` +
                                    (h.leg2_cost > 0
                                      ? ` · ${formatISK(h.leg2_cost)}`
                                      : h.leg2_jumps > 0 ? ' · loading…' : ' · same location')
                                }
                              </div>
                            )}
                          </>
                        ) : (
                          /* Haulage not configured — show as greyed-out formula line */
                          <div className="cost-tooltip-row" style={{ opacity: 0.45 }}>
                            <span>− Haulage</span>
                            <span style={{ color: 'var(--color-text-tertiary)' }}>
                              — not configured
                            </span>
                          </div>
                        )}

                        <div className="cost-tooltip-divider" />
                        <div className="cost-tooltip-row total">
                          <span>= True Profit</span>
                          <span style={{
                            color: trueCostData.true_profit >= 0
                              ? 'var(--color-success)'
                              : 'var(--color-danger)',
                          }}>
                            {formatISK(trueCostData.true_profit)}
                          </span>
                        </div>
                        <div className="cost-tooltip-row">
                          <span>Margin</span>
                          <span style={{
                            color: trueCostData.true_margin >= 0
                              ? 'var(--color-success)'
                              : 'var(--color-danger)',
                          }}>
                            {trueCostData.true_margin.toFixed(2)}%
                          </span>
                        </div>

                        {/* ── Explanatory footer ──────────────────── */}
                        <div className="cost-tooltip-setup" style={{ marginTop: 8, borderTop: '0.5px solid var(--color-border-light)', paddingTop: 6 }}>
                          The opportunity list shows an estimated spread assuming
                          an unresearched blueprint and no taxes — useful for
                          comparing items at a glance. This figure is what actually
                          lands in your wallet: your blueprint's ME research trims
                          material consumption, CONCORD collects its mandatory SCC
                          levy, your structure charges its facility fee, and the
                          broker's cut and transaction tax are applied based on your
                          skills and standings.
                          {allSelfHaul &&
                            ' Self-haul is selected — no contracted freight cost is included in this figure.'
                          }
                          {haulConfigured && !allSelfHaul &&
                            ' Haulage costs are included, covering both the inbound materials run and the outbound finished-goods run.'
                          }
                          {!haulConfigured &&
                            ' Haulage is not configured — open ⚙ One-Time Setup → Haulage to include freight costs.'
                          }
                        </div>
                        {!trueCostData.setup_configured && (
                          <div className="cost-tooltip-setup">
                            Manufacturing fees not included — configure your
                            structure and system in ⚙ One-Time Setup for a complete
                            picture.
                          </div>
                        )}
                        {/* Volume loading warning — only when a provider is selected but volumes haven't loaded */}
                        {hasProviderHaul && h.total === 0 && (
                          <div className="cost-tooltip-setup" style={{ color: 'var(--color-warning)', opacity: 0.85 }}>
                            ⟳ Haulage volumes are loading — item packaged volumes
                            are needed to calculate freight costs. If this persists,
                            run sde-import.js on the server.
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}
    </>
  );
};

export default TrueProfitBox;
