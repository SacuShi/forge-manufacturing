// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import HubBar from '../HubBar';
import { MARKETS } from '../../data/markets';

afterEach(cleanup);

describe('hub strip', () => {
  it('shows buy and build, with no selling step, on Components', () => {
    const jita = MARKETS[0]!;
    render(<HubBar activeTab="components" sourceMarket={jita} sellMarket={jita} loading={false} canDockKeestar
      mfgSystemName="Perimeter" using={false} onUsingChange={() => {}} onSourceChange={() => {}}
      onSellChange={() => {}} onOpenSetup={() => {}} />);
    expect(screen.getByText('Buy required materials from')).toBeTruthy();
    expect(screen.getByText('Build in')).toBeTruthy();
    expect(screen.queryByText(/Sell|Compare/)).toBeNull();
  });
});
