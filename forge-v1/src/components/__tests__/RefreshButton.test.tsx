// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import RefreshButton from '../RefreshButton';

afterEach(cleanup);
const press = () => act(async () => { fireEvent.click(screen.getByRole('button')); });

describe('Refresh my data button', () => {
  it('shows when it last ran', async () => {
    const run = vi.fn().mockResolvedValue(true);
    render(<RefreshButton onRefresh={run} />);
    await press();
    expect(run).toHaveBeenCalled();
    expect(screen.getByRole('button').textContent).toMatch(/Refresh my data.*\d\d:\d\d/);
  });

  it('says when it could not', async () => {
    render(<RefreshButton onRefresh={() => Promise.resolve(false)} />);
    await press();
    expect(screen.getByRole('alert').textContent).toMatch(/log out and in/i);
  });
});
