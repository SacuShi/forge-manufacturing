// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import SystemSearchBox from '../SystemSearchBox';

const NAMES = [
  { system_id: 1, system_name: '4DS-OI', security: -0.4 },
  { system_id: 2, system_name: '4DTQ-K', security: -0.3 },
];

function setup() {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const q = decodeURIComponent(url.split('q=')[1]).toLowerCase();
    return { ok: true, status: 200, json: async () => NAMES.filter((s) => s.system_name.toLowerCase().startsWith(q)) };
  }));
  const onPick = vi.fn();
  render(<SystemSearchBox token="t" systemName={null} onPick={onPick} label="System" />);
  const box = screen.getByRole('combobox');
  return { onPick, box, type: (v: string) => fireEvent.change(box, { target: { value: v } }) };
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('SystemSearchBox', () => {
  it('narrows the list as you type and picks a clicked system', async () => {
    const { onPick, type } = setup();
    type('4D');
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(2));
    fireEvent.mouseDown(screen.getByText('4DTQ-K'));
    expect(onPick).toHaveBeenLastCalledWith(NAMES[1]);
  });

  it('picks a system as soon as its full name is typed', async () => {
    const { onPick, type } = setup();
    type('4ds-oi');
    await waitFor(() => expect(onPick).toHaveBeenLastCalledWith(NAMES[0]));
  });

  it('picks the only match when you leave the box', async () => {
    const { onPick, box, type } = setup();
    type('4DS');
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1));
    fireEvent.blur(box);
    expect(onPick).toHaveBeenLastCalledWith(NAMES[0]);
  });

  it('says when nothing matches', async () => {
    const { type } = setup();
    type('zzz');
    await waitFor(() => expect(screen.getByText(/No systems found/)).toBeTruthy());
  });
});
