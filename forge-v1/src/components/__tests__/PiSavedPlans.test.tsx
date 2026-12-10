// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import PiSavedPlans from '../PiSavedPlans';
import { apiGet, apiPost } from '../../api/client';
import type { SavedPiPlan } from '../../utils/piSavedPlan';

vi.mock('../../api/client', () => ({ apiGet: vi.fn(), apiPost: vi.fn() }));

const plan = (slot: number, name: string, updatedAt: string): SavedPiPlan => ({
  slot, updatedAt, regionId: 10000002, targets: [{ type_id: slot, name, pi_tier: 2 }], colonySlots: 12, mode: 'efficient',
});
const OLD = plan(1, 'Coolant', '2026-01-01T00:00:00Z');
const NEW = plan(2, 'Mechanical Parts', '2026-02-01T00:00:00Z');
const reply = (plans: SavedPiPlan[]) => ({ characterId: 5, characterName: 'Pilot', plans });

function show(current: SavedPiPlan | null = null) {
  const onOpen = vi.fn();
  const view = render(<PiSavedPlans token="t" current={current} regionName={() => 'The Forge'} onOpen={onOpen} />);
  return { onOpen, view };
}

beforeEach(() => { localStorage.clear(); vi.mocked(apiGet).mockReset(); vi.mocked(apiPost).mockReset(); });
afterEach(cleanup);

describe('PiSavedPlans', () => {
  it('reopens the newest plan by itself, and any other on click', async () => {
    vi.mocked(apiGet).mockResolvedValue(reply([OLD, NEW]));
    const { onOpen } = show();
    await screen.findByText('Coolant');
    expect(onOpen).toHaveBeenCalledWith(NEW);
    fireEvent.click(screen.getByText('Coolant'));
    expect(onOpen).toHaveBeenLastCalledWith(OLD);
  });

  it('reopens the plan used last', async () => {
    localStorage.setItem('forge_pi_last_plan_5', '1');
    vi.mocked(apiGet).mockResolvedValue(reply([OLD, NEW]));
    const { onOpen } = show();
    await screen.findByText('Coolant');
    expect(onOpen).toHaveBeenCalledWith(OLD);
  });

  it('does not reopen over the form when the login token refreshes', async () => {
    vi.mocked(apiGet).mockResolvedValue(reply([NEW]));
    const { onOpen, view } = show();
    await screen.findByText('Mechanical Parts');
    view.rerender(<PiSavedPlans token="t2" current={null} regionName={() => 'The Forge'} onOpen={onOpen} />);
    await vi.waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('saves what is on the planner into an empty slot', async () => {
    vi.mocked(apiGet).mockResolvedValue(reply([]));
    vi.mocked(apiPost).mockResolvedValue(reply([OLD]));
    show(OLD);
    fireEvent.click(await screen.findByText('+ Save as plan 1'));
    expect(apiPost).toHaveBeenCalledWith('/api/pi-planner/saved', expect.objectContaining({ slot: 1, targets: OLD.targets }), 't');
    await screen.findByText('Coolant');
  });

  it('cannot save when nothing is filled in', async () => {
    vi.mocked(apiGet).mockResolvedValue(reply([]));
    show(null);
    expect((await screen.findByText('+ Save as plan 1') as HTMLButtonElement).disabled).toBe(true);
  });
});
