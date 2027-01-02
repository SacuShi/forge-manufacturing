// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup, within } from '@testing-library/react';
import ComponentsTabView from '../ComponentsTabView';
import { resetBuildChoicesForTest } from '../../hooks/useBuildChoices';
import { resetStockChoicesForTest } from '../../hooks/useStockChoices';
import { apiGet, apiPost } from '../../api/client';
import type { EsiAsset, EsiBlueprint } from '../../types';

vi.mock('../../api/client', () => ({ apiGet: vi.fn(), apiPost: vi.fn() }));
const get = vi.mocked(apiGet);
const post = vi.mocked(apiPost);

const catalogue = { groups: [
  { label: 'Capital', items: [{ typeId: 1, name: 'Capital Armor Plates', blueprintId: 101 }] },
  { label: 'Advanced (T2)', items: [{ typeId: 2, name: 'Nanomechanical Microprocessor', blueprintId: 102 }] },
] };
const list = {
  lines: [
    { typeId: 34, name: 'Tritanium', need: 100, have: 100, toBuy: 0, cost: 0, priceScope: null },
    { typeId: 35, name: 'Pyerite', need: 500, have: 100, toBuy: 400, cost: 6600, priceScope: 'hub' },
  ],
  goods: 6600, haulingHub: 500, haulingJita: null, total: 7100, haulRouteKnown: true, stockKnown: true,
};
const chain = { regionId: 10000002, materialRegionId: 10000002, token: 't', settingsVersion: 0 };
const listCalls = () => post.mock.calls.filter((c) => c[0] === '/api/shopping-list');
const show = async (blueprints: EsiBlueprint[] = [], assets: EsiAsset[] = []) => {
  render(<ComponentsTabView blueprints={blueprints} assets={assets} chain={chain} token="t" onSelectItem={() => {}} />);
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
};
const tick = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(700); }); };
const type = (value: string) =>
  fireEvent.change(screen.getByLabelText('Quantity of Capital Armor Plates'), { target: { value } });
const openCapital = () => fireEvent.click(screen.getByRole('button', { name: /^▸ Capital/ }));

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  resetBuildChoicesForTest();
  resetStockChoicesForTest();
  get.mockReset(); post.mockReset();
  get.mockResolvedValue(catalogue);
  post.mockImplementation(async (path: string) => (path === '/api/shopping-list' ? list
    : { typeId: 1, manufacturable: true, units: 1, self: { buy: 10, build: 8 }, materials: [] }) as never);
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('Components tab', () => {
  it('does not fold a group away unseen while a search holds it open', async () => {
    await show();
    const search = screen.getByLabelText('Search components');
    openCapital();
    fireEvent.change(search, { target: { value: 'armor' } });
    fireEvent.click(screen.getByRole('button', { name: /^▾ Capital/ }));
    fireEvent.change(search, { target: { value: '' } });
    expect(screen.getByRole('button', { name: /^▾ Capital/ })).toBeTruthy();
  });

  it('adds a component to the list as soon as a quantity is typed', async () => {
    await show(); openCapital(); type('3'); await tick();
    expect(listCalls()).toHaveLength(1);
    expect(listCalls()[0]![1]).toMatchObject({ items: [{ typeId: 1, units: 3 }], use_stock: true });
    expect(screen.getByText(/^Pyerite ×400$/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /add/i })).toBeNull();
  });

  it('takes it off at 0', async () => {
    await show(); openCapital(); type('3'); await tick(); type('0'); await tick();
    expect(listCalls()).toHaveLength(1);
    expect(screen.queryByText(/Pyerite/)).toBeNull();
  });

  it('can leave your stock out of it', async () => {
    await show(); openCapital(); type('3'); await tick();
    fireEvent.click(screen.getByRole('button', { name: 'Buy all' }));
    await tick();
    expect(listCalls()[1]![1]).toMatchObject({ use_stock: false });
  });

  it('lets you keep one material for something else', async () => {
    post.mockResolvedValue({ ...list, lines: [{ ...list.lines[1]!, owned: 100 }] } as never);
    await show(); openCapital(); type('3'); await tick();
    const line = screen.getByRole('group', { name: 'Your Pyerite' });
    fireEvent.click(within(line).getByRole('button', { name: 'buy' }));
    await tick();
    expect(listCalls()[1]![1]).toMatchObject({ use_stock: true, buy_ids: [35] });
    fireEvent.click(screen.getByRole('button', { name: /always bought — reset/ }));
    await tick();
    expect(listCalls()[2]![1]).toMatchObject({ buy_ids: [] });
  });

  it('explains itself on mouseover', async () => {
    await show();
    const text = 'Type a quantity and it is added here. Build lists the ingredients instead of the part. With Use my stock on, what you already own (wherever it sits) is taken off, so you only see what to buy.';
    expect(screen.getByRole('heading', { name: 'Shopping list' }).title).toBe(text);
    expect(screen.getByRole('group', { name: 'Your stock' }).title).toBe(text);
  });

  it('shows covered lines and the haulage figure', async () => {
    await show(); openCapital(); type('3'); await tick();
    expect(screen.getByText('✓ in stock')).toBeTruthy();
    expect(screen.getByText('Hauling from Jita')).toBeTruthy();
    expect(screen.queryByText(/remainder/)).toBeNull();
    expect(screen.getByText('Total to buy')).toBeTruthy();
  });

  it('shows the Jita remainder on its own line when another hub runs short', async () => {
    post.mockResolvedValue({ ...list, haulingHub: 500, haulingJita: 300, total: 7400 } as never);
    render(<ComponentsTabView blueprints={[]} assets={[]} chain={{ ...chain, materialRegionId: 10000043 }} token="t" onSelectItem={() => {}} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    openCapital(); type('3'); await tick();
    expect(screen.getByText('Hauling from Amarr')).toBeTruthy();
    expect(screen.getByText('Hauling remainder from Jita')).toBeTruthy();
  });

  it('opens the component the arrow asked for', async () => {
    render(<ComponentsTabView blueprints={[]} assets={[]} chain={chain} token="t" onSelectItem={() => {}} focus={{ typeId: 2, n: 1 }} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByRole('button', { name: /Advanced \(T2\)/ }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTitle('Close the chain')).toBeTruthy();
    expect(screen.queryByLabelText('Quantity of Capital Armor Plates')).toBeNull();
  });

  it('has a total bar that jumps to the list', async () => {
    const jump = vi.fn();
    Element.prototype.scrollIntoView = jump;
    await show(); openCapital();
    expect(screen.queryByRole('button', { name: /view list/ })).toBeNull();
    type('3'); await tick();
    const bar = screen.getByRole('button', { name: /view list/ });
    expect(bar.textContent).toMatch(/7K/);
    fireEvent.click(bar);
    expect(jump.mock.contexts[0]).toBe(screen.getByRole('complementary'));
  });

  it('never shows or copies the list for the old quantity', async () => {
    await show(); openCapital(); type('3'); await tick();
    type('30');
    expect(screen.queryByText(/Pyerite/)).toBeNull();
    expect((screen.getByRole('button', { name: 'Copy for Multibuy' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('says when a Build choice was listed as Buy', async () => {
    post.mockResolvedValue({ ...list, ignoredIds: [1] } as never);
    await show(); openCapital(); type('3'); await tick();
    expect(screen.getByText(/listed as Buy/).textContent).toContain('Capital Armor Plates');
  });

  it('asks for chains as the signed-in pilot, like the list beside them', async () => {
    render(<ComponentsTabView blueprints={[]} assets={[]} chain={{ ...chain, token: 'alt' }} token="pilot" onSelectItem={() => {}} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    openCapital();
    fireEvent.click(screen.getByTitle('Show the production chain of Capital Armor Plates'));
    await tick();
    expect(post).toHaveBeenCalledWith('/api/material-breakdown', expect.anything(), 'pilot');
  });

  it('shows a dash for a build cost it does not know', async () => {
    post.mockResolvedValue({ typeId: 1, manufacturable: true, units: 1, self: { buy: 10, build: null }, materials: [
      { materialId: 9, name: 'Sub Part', quantity: 2, buy: 500, build: null, priceScope: 'hub', canManufacture: true, activityId: 1, blueprintOwned: true, piTier: null, recommendation: 'buy' }] } as never);
    await show(); openCapital();
    fireEvent.click(screen.getByTitle('Show the production chain of Capital Armor Plates'));
    await tick();
    expect(screen.getByTitle('Open Sub Part in market view').textContent).toMatch(/\/ —$/);
  });

  it('shows 100 at a time, with the totals and the request covering everything', async () => {
    const qty = Object.fromEntries(Array.from({ length: 150 }, (_, i) => [1000 + i, 1]));
    localStorage.setItem('forge.componentQty.v1', JSON.stringify({ qty, useStock: true }));
    post.mockResolvedValue({ ...list, lines: Array.from({ length: 130 }, (_, i) => ({ typeId: i, name: 'Line ' + i, need: 1, have: 0, toBuy: 1, cost: 1, priceScope: 'hub' })) } as never);
    await show(); await tick();
    expect((listCalls()[0]![1] as { items: unknown[] }).items).toHaveLength(150);
    expect(screen.getAllByText(/^Line /)).toHaveLength(100);
    expect(screen.getAllByRole('button', { name: /^Remove / })).toHaveLength(100);
    fireEvent.click(screen.getByRole('button', { name: /^Load next/ }));
    expect(screen.getAllByText(/^Line /)).toHaveLength(130);
    expect(screen.getAllByRole('button', { name: /^Remove / })).toHaveLength(150);
    expect(screen.queryByRole('button', { name: /^Load next/ })).toBeNull();
  });

  const stack = (type_id: number, quantity: number) => ({ type_id, quantity }) as EsiAsset;
  const row = (name: string) => screen.getByRole('group', { name });

  it('shows how many you have in stock, across every stack, and a dash for none', async () => {
    await show([], [stack(1, 5), stack(1, 1235)]);
    openCapital(); fireEvent.click(screen.getByRole('button', { name: /^▸ Advanced/ }));
    expect(within(row('Capital Armor Plates')).getByTitle('In stock').textContent).toBe('1,240');
    expect(within(row('Nanomechanical Microprocessor')).getByTitle('None in stock').textContent).toBe('—');
    expect(screen.getByText('2 items · 1 in stock')).toBeTruthy();
  });

  it('tags a blueprint you hold instead of listing it under Yours', async () => {
    await show([{ type_id: 102 } as EsiBlueprint]);
    expect(screen.queryByText('Yours')).toBeNull();
    openCapital(); fireEvent.click(screen.getByRole('button', { name: /^▸ Advanced/ }));
    expect(within(row('Nanomechanical Microprocessor')).getByText('Blueprint')).toBeTruthy();
    expect(within(row('Capital Armor Plates')).queryByText('Blueprint')).toBeNull();
  });

  it.each([
    ['In stock', 'Capital Armor Plates', 'Nanomechanical Microprocessor'],
    ['Not in stock', 'Nanomechanical Microprocessor', 'Capital Armor Plates'],
    ['Own blueprint', 'Nanomechanical Microprocessor', 'Capital Armor Plates'],
  ])('filters by %s', async (pill, shown, hidden) => {
    await show([{ type_id: 102 } as EsiBlueprint], [stack(1, 3)]);
    fireEvent.click(screen.getByRole('button', { name: pill }));
    expect(screen.getByRole('group', { name: shown })).toBeTruthy();
    expect(screen.queryByRole('group', { name: hidden })).toBeNull();
  });

  it('sorts by most in stock within a group', async () => {
    get.mockResolvedValue({ groups: [{ label: 'Capital', items: [
      { typeId: 1, name: 'Capital Armor Plates', blueprintId: 101 },
      { typeId: 3, name: 'Capital Cargo Bay', blueprintId: 103 }] }] });
    await show([], [stack(3, 9)]); openCapital();
    const order = () => screen.getAllByRole('group').map((g) => g.getAttribute('aria-label')).filter((n) => n?.startsWith('Capital ') && !n.includes(':'));
    expect(order()).toEqual(['Capital Armor Plates', 'Capital Cargo Bay']);
    fireEvent.click(screen.getByRole('button', { name: 'Most in stock' }));
    expect(order()).toEqual(['Capital Cargo Bay', 'Capital Armor Plates']);
  });

  it('search narrows the list and opens the group with matches', async () => {
    await show();
    fireEvent.change(screen.getByPlaceholderText('Search components…'), { target: { value: 'armor' } });
    expect(screen.getByText('Capital Armor Plates')).toBeTruthy();
    expect(screen.queryByText('Nanomechanical Microprocessor')).toBeNull();
  });

  it('opens a component to its chain', async () => {
    await show(); openCapital();
    fireEvent.click(screen.getByTitle('Show the production chain of Capital Armor Plates'));
    await tick();
    expect(post).toHaveBeenCalledWith('/api/material-breakdown', expect.objectContaining({ typeId: 1 }), 't');
  });
});
