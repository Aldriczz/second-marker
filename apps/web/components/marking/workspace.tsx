'use client';

import { useRouter } from 'next/navigation';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { Provider } from 'react-redux';
import type { MarkingSheet } from '@contract';
import { hasUnsaved, marking } from '@/lib/marking/slice';
import { makeMarkingStore, save, useMarking, useMarkingDispatch } from '@/lib/marking/store';
import { MarkingBar } from './bar';
import { MarkingLine } from './line';

interface Props {
  sheet: MarkingSheet;
  userId: string;
}

export function MarkingWorkspace({ sheet, userId }: Props) {
  const router = useRouter();
  const [store] = useState(() => makeMarkingStore(sheet, userId));

  useEffect(() => store.start(), [store]);
  // The page was read again, for example because the other mark came in.
  useEffect(() => {
    store.dispatch(marking.sheetArrived(sheet));
  }, [store, sheet]);
  useEffect(() => {
    // Without a copy in this browser, closing the page would lose something.
    const warn = (event: BeforeUnloadEvent) => {
      const state = store.getState();
      if (hasUnsaved(state) && !state.isKept) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [store]);

  return (
    <Provider store={store}>
      <Sheet sheet={sheet} onSubmitted={() => router.refresh()} />
    </Provider>
  );
}

function Sheet({ sheet, onSubmitted }: { sheet: MarkingSheet; onSubmitted: () => void }) {
  const dispatch = useMarkingDispatch();
  const rubric = useMarking((state) => state.rubric);
  const submitButton = useRef<HTMLButtonElement>(null);

  function handleKeys(event: KeyboardEvent<HTMLFormElement>) {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    const action =
      key === 's'
        ? () => dispatch(save())
        : key === 'y' || (key === 'z' && event.shiftKey)
          ? () => dispatch(marking.redone())
          : key === 'z'
            ? () => dispatch(marking.undone())
            : null;
    if (!action) return;
    // The browser has its own undo for one field, which knows nothing about the others.
    event.preventDefault();
    void action();
  }

  return (
    <form onSubmit={(event) => event.preventDefault()} onKeyDown={handleKeys} noValidate className="flex min-w-0 flex-col">
      <ol className="flex-1 divide-y-2 divide-ink">
        {rubric.map((line, index) => (
          <MarkingLine
            key={line.id}
            line={line}
            nextLineId={rubric[index + 1]?.id ?? null}
            onLastEnter={() => submitButton.current?.click()}
          />
        ))}
      </ol>
      <MarkingBar sheet={sheet} submitButton={submitButton} onSubmitted={onSubmitted} />
    </form>
  );
}
