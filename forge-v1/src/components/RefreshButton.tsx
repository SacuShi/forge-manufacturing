import { useState, type FC } from 'react';

const HELP = 'Reads your assets, blueprints, industry jobs and wallet from EVE again. CCP keeps these for a while (assets up to about an hour), so very recent changes may not show yet. Prices refresh by themselves.';
const clock = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

const RefreshButton: FC<{ onRefresh: () => Promise<boolean> }> = ({ onRefresh }) => {
  const [busy, setBusy] = useState(false);
  const [at, setAt] = useState(clock);   // the login load counts as the first read
  const [failed, setFailed] = useState(false);

  const run = () => {
    setBusy(true);
    setFailed(false);
    onRefresh()
      .then((ok) => { if (ok) setAt(clock()); else setFailed(true); })
      .catch(() => setFailed(true))
      .finally(() => setBusy(false));
  };

  return (
    <>
      <button type="button" className="mfg-location-display" title={HELP} disabled={busy} onClick={run}>
        <span className="mfg-location-value">{busy ? 'Refreshing…' : '⟳ Refresh my data'}</span>
        <span className="mfg-location-label">{at}</span>
      </button>
      {failed && <span className="refresh-failed" role="alert">Couldn't refresh everything. Your EVE login may have expired: log out and in again.</span>}
    </>
  );
};

export default RefreshButton;
