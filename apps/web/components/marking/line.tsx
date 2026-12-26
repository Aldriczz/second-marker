'use client';

import type { KeyboardEvent } from 'react';
import type { RubricLine } from '@contract';
import { type Entry, pointsOf } from '@/lib/marking/merge';
import { marking } from '@/lib/marking/slice';
import { useMarking, useMarkingDispatch } from '@/lib/marking/store';

export const pointsFieldId = (lineId: string) => `points-${lineId}`;

interface Props {
  line: RubricLine;
  nextLineId: string | null;
  onLastEnter: () => void;
}

export function MarkingLine({ line, nextLineId, onLastEnter }: Props) {
  const dispatch = useMarkingDispatch();
  const entry = useMarking((state) => state.entries[line.id]!);
  const other = useMarking((state) => state.conflicts[line.id]);
  const isOpen = useMarking((state) => state.outcome === 'open');
  const isInvalid = pointsOf(line, entry) === 'invalid';

  const change = (field: keyof Entry, value: string) =>
    dispatch(marking.edited({ lineId: line.id, field, value }));

  /** Enter moves down the column of points, as in a spreadsheet. */
  function moveOnEnter(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const next = nextLineId && document.getElementById(pointsFieldId(nextLineId));
    if (next instanceof HTMLInputElement) {
      next.focus();
      next.select();
    } else {
      onLastEnter();
    }
  }

  return (
    <li className="in-use page-right flex flex-wrap items-start gap-x-5 gap-y-3 py-5 max-lg:pl-(--page-side) focus-within:bg-highlight lg:pl-8">
      <div className="min-w-0 flex-1 basis-40">
        <label htmlFor={pointsFieldId(line.id)} className="text-xl font-bold">
          {line.title}
        </label>
        <p id={`guidance-${line.id}`} className="mt-1 text-sm">
          {line.guidance}
        </p>
      </div>
      <div className="ml-auto flex items-center gap-2">
        <input
          id={pointsFieldId(line.id)}
          inputMode="decimal"
          enterKeyHint="next"
          autoComplete="off"
          aria-describedby={`guidance-${line.id}${isInvalid ? ` limits-${line.id}` : ''}`}
          aria-invalid={isInvalid}
          readOnly={!isOpen}
          className="field marks h-16 w-28 text-right text-[2.25rem] leading-none font-extrabold tracking-[-0.03em] read-only:border-transparent read-only:bg-shade"
          value={entry.points}
          onChange={(event) => change('points', event.target.value)}
          onKeyDown={moveOnEnter}
        />
        <span className="marks w-9 text-lg">/{line.maxPoints}</span>
      </div>
      {isInvalid && (
        <p id={`limits-${line.id}`} className="w-full text-right text-sm font-bold">
          0 to {line.maxPoints}, in steps of 0.5. This line is not saved.
        </p>
      )}
      <div className="flex w-full items-baseline gap-3">
        <label htmlFor={`comment-${line.id}`} className="w-18 text-sm font-bold">
          Comment<span className="sr-only"> on {line.title}</span>
        </label>
        <textarea
          id={`comment-${line.id}`}
          rows={1}
          maxLength={2000}
          placeholder={isOpen ? undefined : 'None'}
          readOnly={!isOpen}
          className="field block min-w-0 resize-none field-sizing-content read-only:border-transparent read-only:bg-shade"
          value={entry.comment}
          onChange={(event) => change('comment', event.target.value)}
        />
      </div>
      {other && <Conflict line={line} other={other} />}
    </li>
  );
}

function Conflict({ line, other }: { line: RubricLine; other: Entry }) {
  const dispatch = useMarkingDispatch();
  function settle(keep: 'mine' | 'theirs') {
    dispatch(marking.conflictSettled({ lineId: line.id, keep }));
    // The buttons go away, and the keyboard must not lose its place.
    document.getElementById(pointsFieldId(line.id))?.focus();
  }
  return (
    <div role="group" aria-label={`Two versions of ${line.title}`} className="w-full border-2 border-ink bg-sheet p-4">
      <p role="alert">
        <span className="font-bold">You also changed this line in another window.</span>
      </p>
      <p className="mt-2 break-words">
        There: <span className="marks">{other.points || 'no points'}</span>
        {other.comment ? `, "${other.comment}"` : ', no comment'}
      </p>
      <div className="mt-3 flex flex-wrap gap-3">
        <button type="button" className="button button-plain" onClick={() => settle('mine')}>
          Keep what is here
        </button>
        <button type="button" className="button button-plain" onClick={() => settle('theirs')}>
          Take the other one
        </button>
      </div>
    </div>
  );
}
