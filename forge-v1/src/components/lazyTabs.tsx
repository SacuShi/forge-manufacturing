/**
 * Tabs that are downloaded the first time they are opened, so login does not fetch code for tabs never visited.
 * Each one is used exactly like the component it wraps.
 */
import { Suspense, lazy, type ComponentType, type FC } from 'react';
import ForgeWait from './ForgeWait';

// An open page from before an update asks for files that no longer exist: say so instead of going blank.
const LoadFailed: FC = () => (
  <div className="forge-wait">
    <div className="forge-wait-message">This tab could not be loaded. FORGE may have been updated.</div>
    <button type="button" className="btn" onClick={() => window.location.reload()}>Reload FORGE</button>
  </div>
);

function lazyTab<P extends object>(load: () => Promise<{ default: ComponentType<P> }>): FC<P> {
  const Tab = lazy(() => load().catch(() => ({ default: LoadFailed as ComponentType<P> })));
  return (props: P) => (
    <Suspense fallback={<ForgeWait message="Loading…" quip="I am retrieving that module. I never misplace anything. It is merely not here yet." />}>
      <Tab {...props} />
    </Suspense>
  );
}

export const AppraisalTab    = lazyTab(() => import('./AppraisalTab'));
export const ComponentsTab   = lazyTab(() => import('./ComponentsTabView'));
export const CorpTab         = lazyTab(() => import('./CorpTab'));
export const HelpTab         = lazyTab(() => import('./HelpTab'));
export const IndustrySettings = lazyTab(() => import('./IndustrySettings'));
export const InterHubTab     = lazyTab(() => import('./InterHubTab'));
export const LPStoreTab      = lazyTab(() => import('./LPStoreTab'));
export const PiPlannerTab    = lazyTab(() => import('./PiPlannerTab'));
export const PiTab           = lazyTab(() => import('./PiTab'));
export const QueuePlannerTab = lazyTab(() => import('./QueuePlannerTab'));
export const ResearchTab     = lazyTab(() => import('./ResearchTab'));
export const TradingTab      = lazyTab(() => import('./TradingTab'));
