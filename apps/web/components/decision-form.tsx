'use client';

import { useRouter } from 'next/navigation';
import { useState, type SubmitEvent } from 'react';
import { parsePoints } from '@/lib/scale';
import { api, send } from '@/lib/send';
import { FormMessage } from './form-message';

interface DecisionFormProps {
  submissionId: string;
  average: number;
  maxTotal: number;
  /** The final mark that this one corrects. Without it, the form settles a review. */
  previous?: number;
}

export function DecisionForm({ submissionId, average, maxTotal, previous }: DecisionFormProps) {
  const isCorrection = previous !== undefined;
  const router = useRouter();
  const [mark, setMark] = useState('');
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const parsed = parsePoints(mark, maxTotal, 0.25);

  async function settle(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (parsed === null || parsed === 'invalid') {
      setMessage(`Give a final mark from 0 to ${maxTotal}, in steps of 0.25.`);
      return;
    }
    if (reason.trim() === '') {
      setMessage('Write the reason. Both markers will read it.');
      return;
    }
    setIsSending(true);
    setMessage(null);
    const params = { path: { id: submissionId } };
    const body = { points: parsed, reason };
    const sent = await send(
      isCorrection
        ? api.POST('/api/submissions/{id}/corrections', { params, body: { ...body, previousPoints: previous } })
        : api.POST('/api/submissions/{id}/settlement', { params, body }),
    );
    setIsSending(false);
    if (sent.ok) router.refresh();
    else setMessage(sent.message);
  }

  return (
    // At the bottom of the window until its own place comes, so the marks are read with the decision in reach.
    <form onSubmit={settle} noValidate className={`sheet mt-6 grid gap-3 border-2! border-ink! px-4 py-4 sm:px-6 ${isCorrection ? '' : 'lg:sticky lg:bottom-0 lg:z-10'}`}>
      <div className="grid gap-4 md:grid-cols-[13rem_minmax(0,1fr)_auto] md:items-start">
        <div>
          <label className="label" htmlFor="final-mark">
            {isCorrection ? 'Correct mark' : 'Final mark'} <span className="font-normal text-soft">out of {maxTotal}</span>
          </label>
          <div className="flex gap-2">
            <input
              id="final-mark"
              inputMode="decimal"
              autoComplete="off"
              className="field marks text-lg"
              aria-invalid={parsed === 'invalid'}
              value={mark}
              onChange={(event) => setMark(event.target.value)}
            />
            <button
              type="button"
              className="button button-plain px-3! whitespace-nowrap"
              onClick={() => setMark(String(average))}
            >
              Average {average}
            </button>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="reason">
            Reason <span className="font-normal text-soft">both markers will read it</span>
          </label>
          <textarea
            id="reason"
            rows={1}
            maxLength={2000}
            className="field block resize-none field-sizing-content"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </div>
        <button type="submit" className="button md:mt-[1.625rem]" disabled={isSending}>
          {isSending ? 'Saving' : isCorrection ? 'Store correction' : 'Set final mark'}
        </button>
      </div>
      <FormMessage message={message} />
    </form>
  );
}
