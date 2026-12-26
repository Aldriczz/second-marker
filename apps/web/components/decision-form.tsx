'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type SubmitEvent } from 'react';
import { parsePoints } from '@/lib/scale';
import { api, send } from '@/lib/send';
import { FormMessage } from './form-message';
import { FINAL_LINE } from './print';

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

  // The white line in the large drawing goes to the mark that is typed.
  useEffect(() => {
    const line = document.getElementById(FINAL_LINE);
    if (!line) return;
    const shown = typeof parsed === 'number' ? parsed : previous;
    line.hidden = shown === undefined;
    line.style.left = `${((shown ?? 0) / maxTotal) * 100}%`;
  }, [parsed, previous, maxTotal]);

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
    <form onSubmit={settle} noValidate className="grid gap-3">
      <div className="grid gap-x-6 gap-y-4 md:grid-cols-[17rem_minmax(0,1fr)_auto] md:items-start">
        <div>
          <label className="label" htmlFor="final-mark">
            {isCorrection ? 'Correct mark' : 'Final mark'} <span className="font-normal text-mist">out of {maxTotal}</span>
          </label>
          <div className="flex gap-2">
            <input
              id="final-mark"
              inputMode="decimal"
              autoComplete="off"
              className="field marks h-14 min-w-0 text-[1.75rem] font-extrabold"
              aria-invalid={parsed === 'invalid'}
              value={mark}
              onChange={(event) => setMark(event.target.value)}
            />
            <button
              type="button"
              className="button button-line h-14 px-3! whitespace-nowrap"
              onClick={() => setMark(String(average))}
            >
              Average {average}
            </button>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="reason">
            Reason <span className="font-normal text-mist">both markers will read it</span>
          </label>
          <textarea
            id="reason"
            rows={1}
            maxLength={2000}
            className="field block min-h-14 resize-none py-3.5 field-sizing-content"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </div>
        <button type="submit" className="button button-plain h-14 md:mt-7" disabled={isSending}>
          {isSending ? 'Saving' : isCorrection ? 'Store correction' : 'Set final mark'}
        </button>
      </div>
      <FormMessage message={message} />
    </form>
  );
}
