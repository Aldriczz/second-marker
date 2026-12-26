'use client';

import { useRouter } from 'next/navigation';
import { useState, type SubmitEvent } from 'react';
import { parsePoints } from '@/lib/scale';
import { api, send } from '@/lib/send';
import { FormMessage } from './form-message';
import { LineBar } from './line-bar';

const emptyLine = (key: number) => ({ key, title: '', guidance: '', maxPoints: '' });

export function AssignmentForm() {
  const router = useRouter();
  const [course, setCourse] = useState('');
  const [title, setTitle] = useState('');
  const [tolerance, setTolerance] = useState('');
  const [lineTolerance, setLineTolerance] = useState('50');
  const [lines, setLines] = useState([emptyLine(0), emptyLine(1), emptyLine(2)]);
  const [message, setMessage] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);

  const total = lines.reduce((sum, line) => {
    const parsed = parsePoints(line.maxPoints, 100);
    return typeof parsed === 'number' ? sum + parsed : sum;
  }, 0);

  function change(key: number, field: 'title' | 'guidance' | 'maxPoints', value: string) {
    setLines(lines.map((line) => (line.key === key ? { ...line, [field]: value } : line)));
  }

  async function create(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsedTolerance = parsePoints(tolerance, 900);
    if (typeof parsedTolerance !== 'number') {
      setMessage('Give the tolerance as a whole or half number of points. It can be 0.');
      return;
    }
    // An empty field is null, which means that only the total counts.
    const parsedLineTolerance = parsePoints(lineTolerance, 100, 1);
    if (parsedLineTolerance === 'invalid' || parsedLineTolerance === 0) {
      setMessage('Give the line tolerance as a whole percentage from 1 to 100, or leave it empty.');
      return;
    }
    const rubric = [];
    for (const line of lines) {
      const maxPoints = parsePoints(line.maxPoints, 100);
      if (line.title.trim() === '' || typeof maxPoints !== 'number' || maxPoints === 0) {
        setMessage('Every rubric line needs a name and a maximum from 0.5 to 100.');
        return;
      }
      rubric.push({ title: line.title, guidance: line.guidance, maxPoints });
    }
    setIsSending(true);
    setMessage(null);
    const sent = await send(
      api.POST('/api/assignments', {
        body: {
          course,
          title,
          tolerance: parsedTolerance,
          lineTolerance: parsedLineTolerance,
          rubric,
        },
      }),
    );
    if (sent.ok) {
      router.push(`/assignments/${sent.data.id}`);
      return;
    }
    setMessage(sent.message);
    setIsSending(false);
  }

  return (
    <form onSubmit={create} className="min-w-0">
      <div className="grid gap-4 md:grid-cols-[1fr_1fr_7rem_9rem]">
        <div>
          <label className="label" htmlFor="course">
            Course
          </label>
          <input
            id="course"
            required
            maxLength={80}
            className="field"
            value={course}
            onChange={(event) => setCourse(event.target.value)}
          />
        </div>
        <div>
          <label className="label" htmlFor="title">
            Assignment
          </label>
          <input
            id="title"
            required
            maxLength={120}
            className="field"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </div>
        <div>
          <label className="label" htmlFor="tolerance">
            Tolerance
          </label>
          <input
            id="tolerance"
            required
            inputMode="decimal"
            autoComplete="off"
            aria-describedby="tolerance-help"
            className="field marks"
            value={tolerance}
            onChange={(event) => setTolerance(event.target.value)}
          />
        </div>
        <div>
          <label className="label" htmlFor="line-tolerance">
            Line tolerance, %
          </label>
          <input
            id="line-tolerance"
            inputMode="numeric"
            autoComplete="off"
            aria-describedby="line-tolerance-help"
            className="field marks"
            value={lineTolerance}
            onChange={(event) => setLineTolerance(event.target.value)}
          />
        </div>
      </div>
      <p id="tolerance-help" className="mt-2 max-w-prose">
        The tolerance is in points. Two marks may differ by this much and still be averaged. Above it,
        you decide.
      </p>
      <p id="line-tolerance-help" className="mt-1 max-w-prose">
        The line tolerance is a share of the maximum of each rubric line. When one line differs by more, you
        decide, also when the totals are the same. Leave it empty to look at the total only.
      </p>

      <fieldset className="mt-8">
        <legend className="text-2xl font-extrabold">Rubric</legend>
        <ol className="mt-4 divide-y divide-edge border-y-4 border-ink">
          {lines.map((line, index) => (
            <li
              key={line.key}
              className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3 py-4 md:grid-cols-[14rem_minmax(0,1fr)_6rem_auto] md:items-end"
            >
              <div>
                <label className="label" htmlFor={`title-${line.key}`}>
                  Line {index + 1}
                </label>
                <input
                  id={`title-${line.key}`}
                  maxLength={80}
                  className="field"
                  value={line.title}
                  onChange={(event) => change(line.key, 'title', event.target.value)}
                />
              </div>
              <div className="order-last col-span-2 md:order-none md:col-span-1">
                <label className="label" htmlFor={`guidance-${line.key}`}>
                  What earns the points
                </label>
                <input
                  id={`guidance-${line.key}`}
                  maxLength={500}
                  className="field"
                  value={line.guidance}
                  onChange={(event) => change(line.key, 'guidance', event.target.value)}
                />
              </div>
              <div>
                <label className="label" htmlFor={`max-${line.key}`}>
                  Maximum
                </label>
                <input
                  id={`max-${line.key}`}
                  inputMode="decimal"
                  autoComplete="off"
                  className="field marks"
                  aria-invalid={parsePoints(line.maxPoints, 100) === 'invalid'}
                  value={line.maxPoints}
                  onChange={(event) => change(line.key, 'maxPoints', event.target.value)}
                />
              </div>
              <button
                type="button"
                className="button button-plain order-last col-span-2 md:order-none md:col-span-1"
                aria-label={`Remove line ${index + 1}`}
                disabled={lines.length === 1}
                onClick={() => setLines(lines.filter((other) => other.key !== line.key))}
              >
                Remove
              </button>
            </li>
          ))}
        </ol>
        {total > 0 && (
          <LineBar
            className="mt-5 h-8"
            lines={lines.map((line) => {
              const max = parsePoints(line.maxPoints, 100);
              return { key: line.key, max: typeof max === 'number' ? max : 0, points: null };
            })}
          />
        )}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
          <button
            type="button"
            className="button button-plain"
            disabled={lines.length === 20}
            onClick={() => setLines([...lines, emptyLine(Math.max(...lines.map((line) => line.key)) + 1)])}
          >
            Add a line
          </button>
          <p>
            Total <span className="marks ml-1 text-2xl font-extrabold">{total}</span>
          </p>
        </div>
      </fieldset>

      <div className="mt-6 grid gap-3 pt-2">
        <FormMessage message={message} />
        <button type="submit" className="button justify-self-start" disabled={isSending}>
          {isSending ? 'Creating' : 'Create assignment'}
        </button>
      </div>
    </form>
  );
}
