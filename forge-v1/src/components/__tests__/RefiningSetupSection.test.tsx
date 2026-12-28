// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import RefiningSetupSection from '../RefiningSetupSection';
import RefiningPanel from '../RefiningPanel';
import type { RefiningSetupResponse, RefiningItemResponse } from '../../types';

const apiGet = vi.fn();
const apiPost = vi.fn();
vi.mock('../../api/client', () => ({ apiGet: (...a: unknown[]) => apiGet(...a), apiPost: (...a: unknown[]) => apiPost(...a) }));
vi.mock('../SystemSearchBox', () => ({ default: () => <div>system box</div> }));

const SEC = { hi: 1, low: 1.06, null: 1.12 };
const setup = (over: Partial<RefiningSetupResponse> = {}): RefiningSetupResponse => ({
  facilities: [], default_index: 0, refiner_character_id: null, refiner_name: null, max_locations: 5,
  structures: { '35835': { name: 'Athanor', size: 'M', bonusPct: 2 }, '35836': { name: 'Tatara', size: 'L', bonusPct: 5.5 } },
  rigs: {
    '46635': { name: 'Standup M-Set Ice Grading Processor I', size: 'M', group: 1942, classes: ['ice'], rigPct: 1, sec: SEC },
    '46640': { name: 'Standup L-Set Reprocessing Monitor II', size: 'L', group: 1944, classes: ['asteroid', 'ice', 'moon'], rigPct: 3, sec: SEC },
  },
  ...over,
});
const chars = [{ characterId: 1, name: 'Main', skills: [] }, { characterId: 2, name: 'Miner Alt', skills: [] }];

beforeEach(() => { apiGet.mockReset(); apiPost.mockReset(); });

describe('RefiningSetupSection', () => {
  it('says nothing is assumed until a location is saved', async () => {
    apiGet.mockResolvedValue(setup());
    render(<RefiningSetupSection token="t" characters={chars} />);
    expect(await screen.findByText(/until then FORGE shows no refining yield/)).toBeTruthy();
  });

  it('shows only rigs of the structure\'s size, and saves the location with the chosen refiner', async () => {
    apiGet.mockResolvedValue(setup());
    apiPost.mockImplementation((_p: string, body: { facilities: unknown[]; default_index: number; refiner_character_id: number }) =>
      Promise.resolve({ ok: true, ...body, refiner_name: 'Miner Alt' }));
    render(<RefiningSetupSection token="t" characters={chars} />);
    fireEvent.click(await screen.findByText('+ My structure (Athanor, Tatara…)'));
    expect(screen.getByRole('button', { name: 'Save refining setup' }).hasAttribute('disabled')).toBe(true);   // no structure picked yet
    fireEvent.click(screen.getByLabelText(/Tatara/));
    expect(screen.getByText(/Reprocessing Monitor II/)).toBeTruthy();
    expect(screen.queryByText(/Ice Grading Processor I/)).toBeNull();                                          // an M rig does not fit a Tatara
    fireEvent.click(screen.getByLabelText(/Reprocessing Monitor II/));
    fireEvent.change(screen.getByLabelText('Refiner character'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save refining setup' }));
    await waitFor(() => expect(apiPost).toHaveBeenCalled());
    const [path, body] = apiPost.mock.calls[0] as [string, { facilities: Array<{ structure_type_id: number; rig_ids: number[] }>; refiner_character_id: number }];
    expect(path).toBe('/api/refining-setup');
    expect(body.facilities[0]).toMatchObject({ kind: 'structure', structure_type_id: 35836, rig_ids: [46640] });
    expect(body.refiner_character_id).toBe(2);
    expect(await screen.findByText('Saved.')).toBeTruthy();
  });

  it('refuses an NPC plant outside 30-50%', async () => {
    apiGet.mockResolvedValue(setup());
    render(<RefiningSetupSection token="t" characters={chars} />);
    fireEvent.click(await screen.findByText('+ NPC station'));
    fireEvent.change(screen.getByLabelText('Plant efficiency percentage'), { target: { value: '20' } });
    expect(screen.getByText('Plant efficiency must be 30–50%.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save refining setup' }).hasAttribute('disabled')).toBe(true);
  });
});

describe('RefiningPanel', () => {
  const item = (over: Partial<RefiningItemResponse['reprocessing']> & { needs?: 'setup' }): RefiningItemResponse => ({
    refinable: true, name: 'Veldspar',
    reprocessing: {
      yield_pct: 84.2, per_batch_of_units: 100, input_m3_per_batch: 10, output_m3_per_batch: 4,
      outputs: [{ name: 'Tritanium', quantity: 336.8, m3_each: 0.01, m3_total: 3.37 }],
      yield_basis: { source: 'x', facility: { kind: 'structure', name: 'My Tatara' }, refiner: 'Miner Alt', saved_locations: ['My Tatara', 'Jita'] },
      ...over,
    },
  });

  it('shows the yield and what it came from', async () => {
    apiGet.mockResolvedValue(item({}));
    render(<RefiningPanel typeId={1230} token="t" onOpenSetup={() => {}} />);
    expect(await screen.findByText('84.2% yield')).toBeTruthy();
    expect(screen.queryByText('Tritanium')).toBeNull();                                                       // starts closed
    fireEvent.click(screen.getByRole('button', { name: /Refining/ }));
    expect(screen.getByText(/skills of Miner Alt/)).toBeTruthy();
    expect(screen.getByText('Tritanium')).toBeTruthy();
  });

  it('with no setup shows no yield, labels the figures as the 50% default, and offers the setup page', async () => {
    const open = vi.fn();
    apiGet.mockResolvedValue(item({ yield_pct: null, quantities_are_at_default_50_percent: true, yield_basis: { source: 'unknown', needs: 'setup', message: 'No refining location is saved.' } }));
    render(<RefiningPanel typeId={1230} token="t" onOpenSetup={open} />);
    fireEvent.click(await screen.findByRole('button', { name: /Refining/ }));
    expect(screen.getByText('No refining location is saved.')).toBeTruthy();
    expect(screen.queryByText(/% yield/)).toBeNull();
    expect(screen.getByText(/50% figures for a character with no refining skills, not yours/)).toBeTruthy();
    fireEvent.click(screen.getByText('Open Refining Setup'));
    expect(open).toHaveBeenCalled();
  });

  it('asks again with the implant picked in the box', async () => {
    apiGet.mockResolvedValue(item({ yield_basis: { source: 'x', implant_options: [{ id: 27174, name: 'RX-804', pct: 4 }] } }));
    render(<RefiningPanel typeId={1230} token="t" onOpenSetup={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: /Refining/ }));
    fireEvent.change(screen.getByLabelText('Refining implant'), { target: { value: '27174' } });
    await waitFor(() => expect(apiGet).toHaveBeenLastCalledWith('/api/refining/item/1230?implant=27174', 't'));
    expect(screen.getByLabelText('Refining implant')).toBeTruthy();   // stays up while loading
  });

  it('renders nothing for an item that cannot be refined', async () => {
    apiGet.mockResolvedValue({ refinable: false });
    const { container } = render(<RefiningPanel typeId={5} token="t" onOpenSetup={() => {}} />);
    await waitFor(() => expect(apiGet).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });
});
