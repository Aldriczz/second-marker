'use client';

import Link from 'next/link';
import { type Ref, useRef, useState } from 'react';
import type { MarkingSheet } from '@contract';
import { points } from '@/lib/format';
import { type Entries, pointsOf } from '@/lib/marking/merge';
import { hasUnsaved, marking, type MarkingState } from '@/lib/marking/slice';
import { save, submit, useMarking, useMarkingDispatch } from '@/lib/marking/store';
import { FormMessage } from '../form-message';
import { LineBar } from '../line-bar';
import { pointsFieldId } from './line';

const AFTER_SUBMIT = {
  open: '',
  waiting: 'Your mark is in. You will see both marks when the other marker has submitted.',
  review: 'Both marks are in. They are too far apart, so the coordinator decides.',
  final: 'Both marks are in, and the final mark is set.',
};

function statusText(state: MarkingState): string {
  if (state.sending === 'submitting') return 'Sending your mark';
  if (state.outcome !== 'open') return AFTER_SUBMIT[state.outcome];
  if (state.sending === 'saving') return 'Saving';
  if (state.sending === 'no_connection') {
    return state.isKept
      ? 'No connection. Your changes are kept in this browser and sent later.'
      : 'No connection, and this browser cannot keep your changes. Leave this page open.';
  }
  if (hasUnsaved(state)) return 'Not saved yet';
  return state.version > 0 ? 'Draft saved' : '';
}

interface Props {
  sheet: MarkingSheet;
  submitButton: Ref<HTMLButtonElement>;
  onSubmitted: () => void;
}

export function MarkingBar({ sheet, submitButton, onSubmitted }: Props) {
  const dispatch = useMarkingDispatch();
  const state = useMarking((all) => all);
  const [message, setMessage] = useState<{ text: string; about: Entries } | null>(null);
  const confirmation = useRef<HTMLDialogElement>(null);
  const refusal = message?.about === state.entries ? message.text : null;

  const isOpen = state.outcome === 'open';
  const isSubmitted = !isOpen && state.sending !== 'submitting';
  const parsed = state.rubric.map((line) => pointsOf(line, state.entries[line.id]!));
  const total = parsed.reduce<number>((sum, value) => (typeof value === 'number' ? sum + value : sum), 0);
  const maxTotal = state.rubric.reduce((sum, line) => sum + line.maxPoints, 0);
  const missing = parsed.filter((value) => value === null).length;

  function refuse(text: string, index: number) {
    // Gone as soon as something is changed.
    setMessage({ text, about: state.entries });
    document.getElementById(pointsFieldId(state.rubric[index]!.id))?.focus();
  }

  function askToSubmit() {
    const wrong = parsed.indexOf('invalid');
    if (wrong !== -1) {
      const line = state.rubric[wrong]!;
      return refuse(`${line.title}: give 0 to ${line.maxPoints} points, in steps of 0.5.`, wrong);
    }
    if (missing > 0) {
      const text = `${missing} ${missing === 1 ? 'line has' : 'lines have'} no points yet. Zero is allowed, empty is not.`;
      return refuse(text, parsed.indexOf(null));
    }
    const disputed = state.rubric.findIndex((line) => state.conflicts[line.id]);
    if (disputed !== -1) return refuse('Choose one of the two versions first.', disputed);
    setMessage(null);
    confirmation.current?.showModal();
  }

  async function confirmSubmit() {
    confirmation.current?.close();
    await dispatch(submit(state.entries));
    onSubmitted();
  }

  return (
    <>
      <div className="on-ink page-right bottom-0 grid gap-3 py-4 max-lg:pl-(--page-side) lg:sticky lg:pl-8">
        <FormMessage message={isOpen ? (refusal ?? state.problem) : null} />
        <LineBar
          className="h-5"
          lines={state.rubric.map((line, index) => {
            const value = parsed[index];
            return { key: line.id, max: line.maxPoints, points: typeof value === 'number' ? value : null };
          })}
        />
        <div className="flex flex-wrap items-center justify-end gap-3">
          <div className="min-w-0 basis-full sm:flex-1 sm:basis-40">
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span className="marks text-[3.25rem] leading-[0.9] font-extrabold tracking-[-0.045em]">{total}</span>
              <span className="marks text-lg text-mist">/{maxTotal}</span>
              {isOpen && missing > 0 && (
                <span className="ml-1">
                  {missing} {missing === 1 ? 'line' : 'lines'} left
                </span>
              )}
            </p>
            <p role="status" className={isSubmitted ? 'mt-1 font-bold' : 'min-h-5 text-sm text-mist'}>
              {statusText(state)}
            </p>
          </div>
          {isOpen && (
            <>
              {(state.sending === 'no_connection' || state.sending === 'refused') && hasUnsaved(state) && (
                <button type="button" className="button button-line" onClick={() => dispatch(save())}>
                  Try to save now
                </button>
              )}
              <button
                type="button"
                className="button button-line max-sm:grow"
                disabled={state.past.length === 0}
                onClick={() => dispatch(marking.undone())}
              >
                Undo
              </button>
              <button
                type="button"
                className="button button-line max-sm:grow"
                disabled={state.future.length === 0}
                onClick={() => dispatch(marking.redone())}
              >
                Redo
              </button>
              <button ref={submitButton} type="button" className="button button-plain max-sm:grow" onClick={askToSubmit}>
                Submit mark
              </button>
            </>
          )}
          {isSubmitted && state.outcome !== 'waiting' && (
            <Link href={`/submissions/${sheet.submissionId}`} className="button button-line">
              See both marks
            </Link>
          )}
          {isSubmitted && (
            <Link
              href={sheet.nextSubmissionId ? `/submissions/${sheet.nextSubmissionId}/mark` : '/queue'}
              className="button button-plain"
            >
              {sheet.nextSubmissionId ? 'Mark the next one' : 'Back to my marking'}
            </Link>
          )}
        </div>
      </div>

      <dialog
        ref={confirmation}
        aria-labelledby="confirm-title"
        className="m-auto w-[min(28rem,calc(100vw-2rem))] border-2 border-ink bg-sheet p-6 text-ink backdrop:bg-ink/60"
      >
        <h2 id="confirm-title" className="text-xl font-bold">
          Submit {points(total)} for {sheet.reference}?
        </h2>
        <p className="mt-2 text-soft">You cannot change this mark after you submit it.</p>
        <div className="mt-4 flex flex-wrap justify-end gap-3">
          <button type="button" className="button button-plain" onClick={() => confirmation.current?.close()}>
            Keep editing
          </button>
          <button type="button" className="button" onClick={confirmSubmit}>
            Submit mark
          </button>
        </div>
      </dialog>
    </>
  );
}
