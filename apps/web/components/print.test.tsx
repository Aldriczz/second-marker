// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DecisionForm } from './decision-form';
import { BigPrint, FINAL_LINE, labelRoom } from './print';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

afterEach(cleanup);

const big = (first: number, second: number, final?: number) =>
  render(
    <BigPrint
      first={{ name: 'Nadia', points: first }}
      second={{ name: 'Bram', points: second }}
      max={100}
      tolerance={8}
      final={final}
    />,
  );
const cuts = () => document.querySelectorAll('.print [style*="left"]').length;
const finalLine = () => document.getElementById(FINAL_LINE)!;

describe('BigPrint', () => {
  it('names what both gave and what only one gave, whoever gave more', () => {
    for (const [first, second] of [
      [86.5, 69.5],
      [69.5, 86.5],
    ] as const) {
      big(first, second);
      expect(screen.getByText(/^Both gave/).textContent).toBe('Both gave 69.5');
      expect(screen.getByText(/^Only one gave/).textContent).toBe('Only one gave 17');
      expect(screen.getByText(/^Cut: the tolerance, 8/)).toBeTruthy();
      expect(cuts()).toBe(1);
      cleanup();
    }
  });

  it('is not cut inside the tolerance, and says nothing about a gap that is not there', () => {
    big(60, 65);
    expect(cuts()).toBe(0);
    expect(screen.queryByText(/^Cut/)).toBeNull();
    cleanup();
    big(60, 60);
    expect(screen.queryByText(/^Only one gave/)).toBeNull();
  });

  it('keeps the white words inside the black part', () => {
    expect(labelRoom(0.695)).toBe('flex');
    expect(labelRoom(0.4)).toBe('hidden md:flex');
    expect(labelRoom(0.05)).toBe('hidden');
  });

  it('shows the final mark instead of the tolerance', () => {
    big(43, 53, 52);
    expect(cuts()).toBe(0);
    expect(finalLine().hidden).toBe(false);
    expect(finalLine().style.left).toBe('52%');
    expect(screen.getByText(/White line: final mark/)).toBeTruthy();
  });
});

describe('DecisionForm', () => {
  it('moves the line in the drawing to the mark that is typed, and takes it away again', async () => {
    const user = userEvent.setup();
    big(86.5, 69.5);
    render(<DecisionForm submissionId="s" average={78} maxTotal={100} />);
    expect(finalLine().hidden).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Average 78' }));
    expect(finalLine().hidden).toBe(false);
    expect(finalLine().style.left).toBe('78%');

    await user.type(screen.getByLabelText(/^Final mark/), '9');
    expect(finalLine().hidden).toBe(true);
  });
});
