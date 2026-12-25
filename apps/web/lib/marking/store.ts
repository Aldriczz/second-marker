import {
  configureStore,
  createListenerMiddleware,
  isAnyOf,
  type ThunkAction,
  type UnknownAction,
} from '@reduxjs/toolkit';
import { useDispatch, useSelector } from 'react-redux';
import type { MarkingSheet, MarkLine, SavedDraft, SubmitResult } from '@contract';
import { api, send, type Sent } from '../send';
import { readCopy, removeCopy, storeCopy } from './copies';
import { type Entries, isSame, pointsOf } from './merge';
import { hasUnsaved, initialState, linesToSave, marking, markingReducer, type MarkingState } from './slice';
import { onOtherTab, SAVE_NOW, tellOtherTabs } from './tabs';

const SAVE_AFTER = 1500;
const FIRST_RETRY = 2000;
const LAST_RETRY = 30_000;
// A lost connection often gives no error, only silence.
const NO_ANSWER_AFTER = 15_000;
const CHANGED_ELSEWHERE = 'This mark was changed in another window. Read it again, then submit.';

export interface Lines {
  version: number;
  lines: MarkLine[];
}

const options = (id: string) => ({ params: { path: { id } }, signal: AbortSignal.timeout(NO_ANSWER_AFTER) });
/** The three requests of the page. A test puts its own here. */
export const server = {
  load: (id: string): Promise<Sent<MarkingSheet>> => send(api.GET('/api/submissions/{id}/mark', options(id))),
  save: (id: string, body: Lines): Promise<Sent<SavedDraft>> =>
    send(api.PUT('/api/submissions/{id}/mark', { ...options(id), body })),
  submit: (id: string, body: Lines): Promise<Sent<SubmitResult>> =>
    send(api.POST('/api/submissions/{id}/mark/submit', { ...options(id), body })),
};

interface Extra {
  userId: string;
  server: typeof server;
  /** One request after the other, because each save needs the version that the last one returned. */
  inTurn: <Result>(work: () => Promise<Result>) => Promise<Result>;
}
type Thunk<Result = Promise<void>> = ThunkAction<Result, MarkingState, Extra, UnknownAction>;

function makeTurns(): Extra['inTurn'] {
  let last: Promise<unknown> = Promise.resolve();
  return (work) => {
    const turn = last.then(work, work);
    last = turn;
    return turn;
  };
}

/** Writes the copy in this browser, or deletes it when the server has everything. */
export const keepCopy =
  (): Thunk<void> =>
  (dispatch, getState, { userId }) => {
    const state = getState();
    if (!hasUnsaved(state)) return removeCopy(userId, state.submissionId);
    const isKept = storeCopy(userId, state.submissionId, {
      base: state.saved,
      entries: state.entries,
      disputed: Object.keys(state.conflicts),
    });
    if (isKept !== state.isKept) dispatch(marking.copyWritten(isKept));
  };

const readAgain =
  (): Thunk =>
  async (dispatch, getState, { server }) => {
    const sent = await server.load(getState().submissionId);
    if (sent.ok) dispatch(marking.sheetArrived(sent.data));
    else dispatch(marking.sendingFailed({ kind: kindOf(sent.status), message: sent.message }));
  };

/** Another window has saved something. */
export const catchUp =
  (): Thunk =>
  (dispatch, _, { inTurn }) =>
    inTurn(() => dispatch(readAgain()));

/** No answer, or an answer of something between here and the API. Those can be over in a moment. */
const kindOf = (status: number | null) => (status === null || status >= 500 ? 'no_connection' : 'refused');

export const save =
  (): Thunk =>
  (dispatch, getState, { server, inTurn }) =>
    inTurn(async () => {
      const state = getState();
      const { entries, lines } = linesToSave(state);
      if (state.outcome !== 'open' || lines.length === 0) return;
      dispatch(marking.saveStarted());
      const sent = await server.save(state.submissionId, { version: state.version, lines });
      if (sent.ok) {
        dispatch(marking.saveArrived({ version: sent.data.version, lines: entries }));
        dispatch(keepCopy());
        tellOtherTabs({ type: 'saved', submissionId: state.submissionId });
      } else if (sent.status === 409) {
        await dispatch(readAgain());
      } else {
        const message = sent.status === null ? 'The server did not answer. This page tries again by itself.' : sent.message;
        dispatch(marking.sendingFailed({ kind: kindOf(sent.status), message }));
      }
    });

/** Sends what the marker has confirmed. While it waited for its turn, another window may have changed it. */
export const submit =
  (confirmed: Entries): Thunk =>
  (dispatch, getState, { server, inTurn }) =>
    inTurn(async () => {
      const state = getState();
      if (state.outcome !== 'open') return;
      const lines: MarkLine[] = [];
      for (const line of state.rubric) {
        const entry = state.entries[line.id]!;
        const points = pointsOf(line, entry);
        if (typeof points !== 'number' || state.conflicts[line.id] || !isSame(entry, confirmed[line.id]!)) {
          dispatch(marking.sendingFailed({ kind: 'refused', message: CHANGED_ELSEWHERE }));
          return;
        }
        lines.push({ rubricLineId: line.id, points, comment: entry.comment });
      }
      dispatch(marking.submitStarted());
      const sent = await server.submit(state.submissionId, { version: state.version, lines });
      if (sent.ok) {
        dispatch(marking.submitArrived(sent.data.outcome));
        tellOtherTabs({ type: 'saved', submissionId: state.submissionId });
      } else {
        const message = sent.status === 409 ? CHANGED_ELSEWHERE : sent.message;
        // Not tried again by itself: only the marker decides when a mark is final.
        dispatch(marking.sendingFailed({ kind: 'refused', message }));
        if (sent.status === 409) await dispatch(readAgain());
      }
      dispatch(keepCopy());
    });

/** One store for each open sheet. Call start() in the browser, and the function it returns at the end. */
export function makeMarkingStore(sheet: MarkingSheet, userId: string, requests = server) {
  const listeners = createListenerMiddleware();
  const listen = listeners.startListening.withTypes<MarkingState, MarkingStore['dispatch']>();
  const store = configureStore({
    reducer: markingReducer,
    preloadedState: initialState(sheet),
    middleware: (defaults) =>
      defaults({
        thunk: { extraArgument: { userId, server: requests, inTurn: makeTurns() } satisfies Extra },
      }).prepend(listeners.middleware),
  });
  let retry = FIRST_RETRY;

  listen({
    matcher: isAnyOf(
      marking.edited,
      marking.undone,
      marking.redone,
      marking.conflictSettled,
      marking.sheetArrived,
      marking.copyFound,
    ),
    effect: async (_, { cancelActiveListeners, delay, dispatch }) => {
      cancelActiveListeners();
      dispatch(keepCopy());
      await delay(SAVE_AFTER);
      // Not awaited, or the next key would cancel a request that is already on its way.
      void dispatch(save());
    },
  });
  listen({
    actionCreator: marking.sendingFailed,
    effect: async ({ payload }, { cancelActiveListeners, delay, dispatch }) => {
      cancelActiveListeners();
      dispatch(keepCopy());
      if (payload.kind !== 'no_connection') return;
      await delay(retry);
      retry = Math.min(retry * 2, LAST_RETRY);
      void dispatch(save());
    },
  });
  listen({
    actionCreator: marking.saveArrived,
    effect: () => {
      retry = FIRST_RETRY;
    },
  });

  return Object.assign(store, {
    start() {
      const copy = readCopy(userId, sheet.submissionId);
      if (copy) store.dispatch(marking.copyFound(copy));
      const saveNow = () => {
        store.dispatch(keepCopy());
        void store.dispatch(save());
      };
      const saveWhenHidden = () => document.hidden && saveNow();
      const stopHearing = onOtherTab((message) => {
        if (message.type === 'saved' && message.submissionId === sheet.submissionId) void store.dispatch(catchUp());
      });
      window.addEventListener('online', saveNow);
      window.addEventListener(SAVE_NOW, saveNow);
      document.addEventListener('visibilitychange', saveWhenHidden);
      return () => {
        stopHearing();
        window.removeEventListener('online', saveNow);
        window.removeEventListener(SAVE_NOW, saveNow);
        document.removeEventListener('visibilitychange', saveWhenHidden);
        saveNow();
      };
    },
  });
}

export type MarkingStore = ReturnType<typeof makeMarkingStore>;
export const useMarkingDispatch = useDispatch.withTypes<MarkingStore['dispatch']>();
export const useMarking = useSelector.withTypes<MarkingState>();
