// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import PlanButton from '../PlanButton';
import { resetComponentIdsForTest } from '../../hooks/componentLink';
import { apiGet } from '../../api/client';

vi.mock('../../api/client', () => ({ apiGet: vi.fn() }));
vi.mocked(apiGet).mockResolvedValue({ groups: [{ label: 'Capital', items: [{ typeId: 1, name: 'Plates', blueprintId: 101 }] }] });

afterEach(() => { cleanup(); resetComponentIdsForTest(); });

describe('the arrow to the Components page', () => {
  it('asks for that component, without also clicking the row around it', async () => {
    const opened = vi.fn(), row = vi.fn();
    window.addEventListener('forge:open-component', (e) => opened((e as CustomEvent).detail));
    await act(async () => { render(<div onClick={row} onKeyDown={row}><PlanButton typeId={1} name="Plates" /></div>); });
    const b = screen.getByRole('button', { name: 'Open Plates on the Components page' });
    fireEvent.keyDown(b, { key: 'Enter' });
    fireEvent.click(b);
    expect(opened).toHaveBeenCalledWith(1);
    expect(row).not.toHaveBeenCalled();
    expect(b.title).toBe('Open Plates on the Components page');
  });

  it('is not shown for anything that is not a component', async () => {
    await act(async () => { render(<PlanButton typeId={34} name="Tritanium" />); });
    expect(screen.queryByRole('button')).toBeNull();
  });
});
