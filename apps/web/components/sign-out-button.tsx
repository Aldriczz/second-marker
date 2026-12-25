'use client';

import { useRef, useState } from 'react';
import { countCopies, removeAllCopies } from '@/lib/marking/copies';
import { SAVE_NOW, tellOtherTabs } from '@/lib/marking/tabs';
import { api, send } from '@/lib/send';

const LAST_CHANCE = 2000;

/** True when the open sheets could send everything in time. */
async function sendWhatIsLeft(userId: string): Promise<boolean> {
  window.dispatchEvent(new Event(SAVE_NOW));
  const end = Date.now() + LAST_CHANCE;
  while (countCopies(userId) > 0 && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 100));
  return countCopies(userId) === 0;
}

export function SignOutButton({ userId }: { userId: string }) {
  const [hasFailed, setHasFailed] = useState(false);
  const [unsent, setUnsent] = useState(0);
  const question = useRef<HTMLDialogElement>(null);

  async function ask() {
    if (countCopies(userId) === 0 || (await sendWhatIsLeft(userId))) return signOut();
    setUnsent(countCopies(userId));
    question.current?.showModal();
  }

  async function signOut() {
    const sent = await send(api.POST('/api/auth/logout'));
    question.current?.close();
    if (!sent.ok) return setHasFailed(true);
    removeAllCopies();
    tellOtherTabs({ type: 'session', userId: null });
    // A full page load, so nothing of the last person stays in memory on a shared computer.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign('/login');
  }

  return (
    <>
      <button
        type="button"
        onClick={ask}
        className="min-h-11 px-1 underline decoration-edge underline-offset-4 hover:decoration-sheet focus-visible:outline-sheet"
      >
        {hasFailed ? 'Not signed out. Try again' : 'Sign out'}
      </button>
      <dialog
        ref={question}
        aria-labelledby="unsent-title"
        className="m-auto w-[min(28rem,calc(100vw-2rem))] border-2 border-ink bg-sheet p-5 text-ink backdrop:bg-ink/60"
      >
        <h2 id="unsent-title" className="text-lg font-bold">
          {unsent === 1 ? 'One sheet has' : `${unsent} sheets have`} changes that are not saved
        </h2>
        <p className="mt-2 text-soft">
          They are only in this browser. If you sign out, they are deleted, so nobody finds them on a shared computer.
        </p>
        <div className="mt-4 flex flex-wrap justify-end gap-3">
          <button type="button" className="button button-plain" onClick={signOut}>
            Delete them and sign out
          </button>
          <button type="button" className="button" onClick={() => question.current?.close()}>
            Stay signed in
          </button>
        </div>
      </dialog>
    </>
  );
}
