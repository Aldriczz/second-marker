// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MarkingSheet } from '@contract';
import { allowCopies, countCopies, keepOnlyCopiesOf, removeAllCopies } from '@/lib/marking/copies';
import { type Lines, server } from '@/lib/marking/store';
import { SAVE_NOW } from '@/lib/marking/tabs';
import { MarkingWorkspace } from './workspace';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined }) }));

const DESIGN = 'line-design';
const WRITING = 'line-writing';

/** A server with one mark, which follows the rule of the real one about versions. */
function fakeServer() {
  const stored: Record<string, { points: number | null; comment: string }> = {
    [DESIGN]: { points: null, comment: '' },
    [WRITING]: { points: null, comment: '' },
  };
  const state = { version: 0, isSubmitted: false, isAway: false, stored, saves: [] as Lines[] };
  const away = { ok: false as const, message: 'The server did not answer.', status: null };
  const conflict = { ok: false as const, message: 'This mark was changed in another window.', status: 409 };

  function take({ version, lines }: Lines) {
    if (version !== state.version || state.isSubmitted) return false;
    for (const line of lines) stored[line.rubricLineId] = { points: line.points, comment: line.comment.trim() };
    state.version += 1;
    return true;
  }
  const sheet = (): MarkingSheet => ({
    submissionId: 'submission-1',
    reference: 'S-001',
    course: 'Testing',
    assignmentTitle: 'Report',
    work: 'An invented answer.',
    hasFile: false,
    rubric: [
      { id: DESIGN, title: 'Design', guidance: 'Is it sound?', maxPoints: 30 },
      { id: WRITING, title: 'Writing', guidance: 'Is it clear?', maxPoints: 20 },
    ],
    lines: Object.entries(stored).map(([rubricLineId, line]) => ({ rubricLineId, ...line })),
    version: state.version,
    outcome: state.isSubmitted ? 'waiting' : 'open',
    nextSubmissionId: null,
  });
  vi.spyOn(server, 'load').mockImplementation(async () => (state.isAway ? away : { ok: true, data: sheet() }));
  vi.spyOn(server, 'save').mockImplementation(async (_, body) => {
    if (state.isAway) return away;
    state.saves.push(body);
    return take(body) ? { ok: true, data: { version: state.version } } : conflict;
  });
  vi.spyOn(server, 'submit').mockImplementation(async (_, body) => {
    if (state.isAway) return away;
    if (!take(body)) return conflict;
    state.isSubmitted = true;
    return { ok: true, data: { outcome: 'waiting' } };
  });
  return { state, sheet, takeFromElsewhere: take };
}

let fake: ReturnType<typeof fakeServer>;
let user: ReturnType<typeof userEvent.setup>;
const open = (userId = 'nadia') => render(<MarkingWorkspace sheet={fake.sheet()} userId={userId} />);
const design = () => screen.getByLabelText<HTMLInputElement>('Design');
const writing = () => screen.getByLabelText<HTMLInputElement>('Writing');
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear();
  allowCopies();
  fake = fakeServer();
  user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
});
afterEach(async () => {
  cleanup();
  // Closing a page starts a last save.
  await vi.advanceTimersByTimeAsync(0);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('saves by itself after a pause, only the changed line, and leaves no copy behind', async () => {
  open();
  await user.type(design(), '12,5');
  expect(fake.state.saves).toEqual([]);
  expect(countCopies('nadia')).toBe(1);
  await wait(1600);
  expect(fake.state.saves).toEqual([
    { version: 0, lines: [{ rubricLineId: DESIGN, points: 12.5, comment: '' }] },
  ]);
  expect(screen.getByText('Draft saved')).toBeTruthy();
  expect(countCopies('nadia')).toBe(0);
});

it('does not send points that are not possible, and still saves the other line', async () => {
  open();
  await user.type(design(), '99');
  await user.type(writing(), '15');
  await wait(1600);
  expect(fake.state.stored[DESIGN]!.points).toBeNull();
  expect(fake.state.stored[WRITING]!.points).toBe(15);
  expect(design().getAttribute('aria-invalid')).toBe('true');
  expect(screen.getByText('Not saved yet')).toBeTruthy();
});

it('goes back and forward through both fields', async () => {
  open();
  await user.type(design(), '12');
  await user.type(writing(), '15');
  fireEvent.keyDown(writing(), { key: 'z', ctrlKey: true });
  expect(writing().value).toBe('');
  expect(design().value).toBe('12');
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  expect(design().value).toBe('');
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Undo' }).disabled).toBe(true);
  fireEvent.keyDown(writing(), { key: 'y', ctrlKey: true });
  fireEvent.keyDown(writing(), { key: 'Z', ctrlKey: true, shiftKey: true });
  expect([design().value, writing().value]).toEqual(['12', '15']);
  await wait(1600);
  expect(fake.state.stored[WRITING]!.points).toBe(15);
});

it('keeps the work when the connection is lost, and sends it when the connection is back', async () => {
  open();
  fake.state.isAway = true;
  await user.type(design(), '20');
  await wait(1600);
  expect(screen.getByText('No connection. Your changes are kept in this browser and sent later.')).toBeTruthy();
  expect(design().value).toBe('20');
  fake.state.isAway = false;
  await wait(2100);
  expect(fake.state.stored[DESIGN]!.points).toBe(20);
  expect(screen.getByText('Draft saved')).toBeTruthy();
});

it('finds the work again after the page was closed without a connection', async () => {
  fake.state.isAway = true;
  const page = open();
  await user.type(design(), '20');
  await wait(100);
  page.unmount();
  await wait(100);
  expect(countCopies('nadia')).toBe(1);

  fake.state.isAway = false;
  open();
  expect(design().value).toBe('20');
  await wait(1600);
  expect(fake.state.stored[DESIGN]!.points).toBe(20);
  expect(countCopies('nadia')).toBe(0);
});

it('takes over the line that only another tab changed', async () => {
  open();
  await user.type(design(), '12');
  fake.takeFromElsewhere({ version: 0, lines: [{ rubricLineId: WRITING, points: 7, comment: 'There' }] });
  await wait(1600);
  await wait(1600);
  expect(writing().value).toBe('7');
  expect(fake.state.stored).toEqual({
    [DESIGN]: { points: 12, comment: '' },
    [WRITING]: { points: 7, comment: 'There' },
  });
});

it.each([
  ['Keep what is here', 12],
  ['Take the other one', 25],
])('asks when both tabs changed one line: %s', async (answer, points) => {
  const page = open();
  await user.type(design(), '12');
  fake.takeFromElsewhere({ version: 0, lines: [{ rubricLineId: DESIGN, points: 25, comment: '' }] });
  await wait(3200);
  expect(screen.getByText('You also changed this line in another window.')).toBeTruthy();
  expect(fake.state.stored[DESIGN]!.points).toBe(25);

  // The question is still there after the page is opened again.
  page.unmount();
  open();
  await user.click(screen.getByRole('button', { name: answer }));
  expect(document.activeElement).toBe(design());
  await wait(1600);
  expect(design().value).toBe(String(points));
  expect(fake.state.stored[DESIGN]!.points).toBe(points);
  expect(screen.queryByText('You also changed this line in another window.')).toBeNull();
});

it('hears from another tab that something was saved', async () => {
  open();
  fake.takeFromElsewhere({ version: 0, lines: [{ rubricLineId: DESIGN, points: 25, comment: '' }] });
  const tab = new BroadcastChannel('second-marker');
  tab.postMessage({ type: 'saved', submissionId: 'submission-1' });
  await waitFor(() => expect(design().value).toBe('25'));
  tab.close();
});

it('opens the fields again when the submitted mark did not arrive', async () => {
  open();
  await user.type(design(), '20');
  await user.type(writing(), '10');
  fake.state.isAway = true;
  await user.click(screen.getByRole('button', { name: 'Submit mark' }));
  const buttons = screen.getAllByRole('button', { name: 'Submit mark' });
  await user.click(buttons.at(-1)!);
  await wait(100);
  expect(screen.getByRole('alert').textContent).toBe('The server did not answer.');
  expect(design().readOnly).toBe(false);
  expect(fake.state.isSubmitted).toBe(false);

  fake.state.isAway = false;
  await user.click(screen.getByRole('button', { name: 'Submit mark' }));
  await user.click(screen.getAllByRole('button', { name: 'Submit mark' }).at(-1)!);
  await wait(100);
  expect(fake.state.isSubmitted).toBe(true);
  expect(design().readOnly).toBe(true);
  expect(screen.getByText(/^Your mark is in/)).toBeTruthy();
});

const submitButtons = () => screen.getAllByRole('button', { name: 'Submit mark' });
const CHANGED = 'This mark was changed in another window. Read it again, then submit.';

it('does not turn a line that another tab has emptied into zero points', async () => {
  open();
  await user.type(design(), '20');
  await user.type(writing(), '10');
  await wait(1600);
  await user.click(submitButtons()[0]!);
  fake.takeFromElsewhere({ version: 1, lines: [{ rubricLineId: WRITING, points: null, comment: '' }] });
  const tab = new BroadcastChannel('second-marker');
  tab.postMessage({ type: 'saved', submissionId: 'submission-1' });
  await waitFor(() => expect(writing().value).toBe(''));
  tab.close();
  await user.click(submitButtons().at(-1)!);
  await wait(100);
  expect(fake.state.isSubmitted).toBe(false);
  expect(fake.state.stored[WRITING]!.points).toBeNull();
  expect(screen.getByText(CHANGED)).toBeTruthy();
  expect(writing().readOnly).toBe(false);
});

it.each([
  ['the same line, so there is a question to answer', DESIGN],
  ['another line, so the confirmed total is an old one', WRITING],
])('does not submit when a save before it finds a change of %s', async (_, lineId) => {
  open();
  await user.type(design(), '20');
  await user.type(writing(), '10');
  await wait(1600);
  // This save is still under way when the mark is confirmed.
  let answer = () => undefined as void;
  const conflict = { ok: false as const, message: 'This mark was changed in another window.', status: 409 };
  vi.spyOn(server, 'save').mockImplementationOnce(
    () => new Promise((resolve) => { answer = () => resolve(conflict); }),
  );
  await user.clear(design());
  await user.type(design(), '21');
  await wait(1600);
  await user.click(submitButtons()[0]!);
  await user.click(submitButtons().at(-1)!);
  fake.takeFromElsewhere({ version: 1, lines: [{ rubricLineId: lineId, points: 5, comment: '' }] });
  answer();
  await wait(100);
  expect(fake.state.isSubmitted).toBe(false);
  expect(screen.getByText(CHANGED)).toBeTruthy();
  expect(design().readOnly).toBe(false);
});

it('does not submit with an empty line', async () => {
  open();
  await user.type(design(), '20');
  await user.click(screen.getByRole('button', { name: 'Submit mark' }));
  expect(screen.getByRole('alert').textContent).toContain('1 line has no points yet');
  expect(document.activeElement).toBe(writing());
});

it('leaves nothing on a shared computer', async () => {
  fake.state.isAway = true;
  open();
  await user.type(design(), '20');
  expect(countCopies('nadia')).toBe(1);

  // Another person signs in after the session has ended by itself.
  keepOnlyCopiesOf('bram');
  expect(localStorage.length).toBe(0);

  // Signing out, while the page is still open and wants to write its copy again.
  allowCopies();
  await user.type(design(), '1');
  removeAllCopies();
  await user.type(design(), '2');
  window.dispatchEvent(new Event(SAVE_NOW));
  await wait(3000);
  expect(localStorage.length).toBe(0);
});

it('forgets a copy after twelve hours', async () => {
  fake.state.isAway = true;
  const page = open();
  await user.type(design(), '20');
  page.unmount();
  vi.setSystemTime(Date.now() + 12 * 60 * 60 * 1000);
  open();
  expect(design().value).toBe('');
});
