import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { MarkerOutcome, MarkingSheet, MarkLine, RubricLine } from '@contract';
import type { Copy } from './copies';
import { type Entries, type Entry, isSame, mergeEntries, pointsOf, toEntries } from './merge';

const UNDO_STEPS = 100;
// Letters typed quickly into one field are one step.
const ONE_STEP_MS = 1000;

export interface MarkingState {
  submissionId: string;
  rubric: RubricLine[];
  outcome: MarkerOutcome;
  /** The state of the server that this page knows. */
  version: number;
  saved: Entries;
  /** What is on the page. */
  entries: Entries;
  /** Lines that were changed here and in another window. The other version waits for a decision. */
  conflicts: Entries;
  past: Entries[];
  future: Entries[];
  lastEdit: { field: string; at: number } | null;
  /** "refused" means that trying again by itself would not help. */
  sending: 'no' | 'saving' | 'submitting' | 'no_connection' | 'refused';
  problem: string | null;
  /** False when this browser cannot keep a copy. */
  isKept: boolean;
}

export function initialState(sheet: MarkingSheet): MarkingState {
  const entries = toEntries(sheet.lines);
  return {
    submissionId: sheet.submissionId,
    rubric: sheet.rubric,
    outcome: sheet.outcome,
    version: sheet.version,
    saved: entries,
    entries,
    conflicts: {},
    past: [],
    future: [],
    lastEdit: null,
    sending: 'no',
    problem: null,
    isKept: true,
  };
}

/** Joins what the server has now with what is on the page. */
function merge(state: MarkingState, base: Entries, mine: Entries, theirs: Entries, disputed: string[]) {
  const { entries, conflicts } = mergeEntries(base, mine, theirs);
  // A question that nobody has answered yet stays open.
  for (const id of disputed) {
    if (theirs[id] && !isSame(entries[id]!, theirs[id])) conflicts[id] = theirs[id];
  }
  const isChanged = Object.entries(entries).some(([id, entry]) => !isSame(entry, state.entries[id]!));
  if (isChanged) {
    // Going back would take away what somebody did in another window.
    state.past = [];
    state.future = [];
    state.lastEdit = null;
  }
  state.entries = entries;
  state.conflicts = conflicts;
  state.saved = theirs;
}

const slice = createSlice({
  name: 'marking',
  // Every page starts with its own sheet, see store.ts.
  initialState: null as unknown as MarkingState,
  reducers: {
    edited: {
      reducer(state, { payload }: PayloadAction<{ lineId: string; field: keyof Entry; value: string; at: number }>) {
        if (state.outcome !== 'open') return;
        const field = `${payload.lineId}:${payload.field}`;
        const continues = state.lastEdit?.field === field && payload.at - state.lastEdit.at < ONE_STEP_MS;
        if (!continues) state.past = [...state.past, state.entries].slice(-UNDO_STEPS);
        state.lastEdit = { field, at: payload.at };
        state.future = [];
        state.entries = {
          ...state.entries,
          [payload.lineId]: { ...state.entries[payload.lineId]!, [payload.field]: payload.value },
        };
      },
      prepare: (edit: { lineId: string; field: keyof Entry; value: string }) => ({
        payload: { ...edit, at: Date.now() },
      }),
    },
    undone(state) {
      const before = state.past.pop();
      if (!before || state.outcome !== 'open') return;
      state.future.push(state.entries);
      state.entries = before;
      state.lastEdit = null;
    },
    redone(state) {
      const after = state.future.pop();
      if (!after || state.outcome !== 'open') return;
      state.past.push(state.entries);
      state.entries = after;
      state.lastEdit = null;
    },
    /** The server was read again. An older answer can arrive late and is ignored. */
    sheetArrived(state, { payload: sheet }: PayloadAction<MarkingSheet>) {
      if (sheet.version < state.version) return;
      if (state.sending !== 'refused' || sheet.outcome !== 'open') {
        state.sending = 'no';
        state.problem = null;
      }
      state.version = sheet.version;
      state.outcome = sheet.outcome;
      const theirs = toEntries(sheet.lines);
      if (sheet.outcome === 'open') merge(state, state.saved, state.entries, theirs, Object.keys(state.conflicts));
      else Object.assign(state, { entries: theirs, saved: theirs, conflicts: {}, past: [], future: [] });
    },
    copyFound(state, { payload: copy }: PayloadAction<Copy>) {
      if (state.outcome === 'open') merge(state, copy.base, copy.entries, state.saved, copy.disputed);
    },
    conflictSettled(state, { payload }: PayloadAction<{ lineId: string; keep: 'mine' | 'theirs' }>) {
      const theirs = state.conflicts[payload.lineId];
      if (!theirs) return;
      if (payload.keep === 'theirs') {
        state.past = [...state.past, state.entries].slice(-UNDO_STEPS);
        state.future = [];
        state.lastEdit = null;
        state.entries = { ...state.entries, [payload.lineId]: theirs };
      }
      delete state.conflicts[payload.lineId];
    },
    copyWritten(state, { payload }: PayloadAction<boolean>) {
      state.isKept = payload;
    },
    saveStarted(state) {
      state.sending = 'saving';
      state.problem = null;
    },
    /** Changes only what is known as saved. The marker may have typed more in the meantime. */
    saveArrived(state, { payload }: PayloadAction<{ version: number; lines: Entries }>) {
      state.sending = 'no';
      state.version = payload.version;
      state.saved = { ...state.saved, ...payload.lines };
    },
    submitStarted(state) {
      state.sending = 'submitting';
      state.problem = null;
      // The fields close before the server has answered. sendingFailed opens them again.
      state.outcome = 'waiting';
    },
    submitArrived(state, { payload }: PayloadAction<MarkerOutcome>) {
      state.sending = 'no';
      state.version += 1;
      state.outcome = payload;
      Object.assign(state, { saved: state.entries, past: [], future: [] });
    },
    sendingFailed(state, { payload }: PayloadAction<{ kind: 'no_connection' | 'refused'; message: string }>) {
      if (state.sending === 'submitting') state.outcome = 'open';
      state.sending = payload.kind;
      state.problem = payload.message;
    },
  },
});

export const marking = slice.actions;
export const markingReducer = slice.reducer;

/** The lines that the server does not have yet and can take. */
export function linesToSave(state: MarkingState): { entries: Entries; lines: MarkLine[] } {
  const entries: Entries = {};
  const lines: MarkLine[] = [];
  for (const line of state.rubric) {
    const entry = state.entries[line.id]!;
    const points = pointsOf(line, entry);
    if (points === 'invalid' || state.conflicts[line.id] || isSame(entry, state.saved[line.id]!)) continue;
    entries[line.id] = entry;
    lines.push({ rubricLineId: line.id, points, comment: entry.comment });
  }
  return { entries, lines };
}

export const hasUnsaved = (state: MarkingState) =>
  state.outcome === 'open' && state.rubric.some((line) => !isSame(state.entries[line.id]!, state.saved[line.id]!));
