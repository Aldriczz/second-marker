'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, type SubmitEvent } from 'react';
import { api, send } from '@/lib/send';
import { FormMessage } from './form-message';

export function AddSubmissionForm({ assignmentId }: { assignmentId: string }) {
  const router = useRouter();
  const referenceField = useRef<HTMLInputElement>(null);
  const [reference, setReference] = useState('');
  const [work, setWork] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [lastAdded, setLastAdded] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);

  async function add(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSending(true);
    setMessage(null);
    const sent = await send(
      api.POST('/api/assignments/{id}/submissions', {
        params: { path: { id: assignmentId } },
        body: { reference, work },
      }),
    );
    setIsSending(false);
    if (!sent.ok) {
      setMessage(sent.message);
      return;
    }
    setLastAdded(reference);
    setReference('');
    setWork('');
    // Back to the first field, so a stack of submissions can be typed without the mouse.
    referenceField.current?.focus();
    router.refresh();
  }

  return (
    <form onSubmit={add} className="sheet grid gap-4 p-4 sm:p-5">
      <div>
        <label className="label" htmlFor="reference">
          Reference <span className="font-normal text-soft">not the name of the student</span>
        </label>
        <input
          ref={referenceField}
          id="reference"
          required
          maxLength={40}
          autoComplete="off"
          className="field marks"
          value={reference}
          onChange={(event) => setReference(event.target.value)}
        />
      </div>
      <div>
        <label className="label" htmlFor="submitted-work">
          Submitted work
        </label>
        <textarea
          id="submitted-work"
          required
          rows={4}
          maxLength={40000}
          className="field"
          value={work}
          onChange={(event) => setWork(event.target.value)}
        />
      </div>
      <FormMessage message={message} />
      <div className="flex flex-wrap items-center gap-4">
        <button type="submit" className="button" disabled={isSending}>
          {isSending ? 'Adding' : 'Add submission'}
        </button>
        <p role="status" className="text-sm text-soft">
          {lastAdded && `${lastAdded} was added.`}
        </p>
      </div>
    </form>
  );
}
