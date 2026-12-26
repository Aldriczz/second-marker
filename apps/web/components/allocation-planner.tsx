'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { AllocationPreview, AllocationView, PairCount } from '@contract';
import { amount } from '@/lib/format';
import { spread } from '@/lib/scale';
import { api, send } from '@/lib/send';
import { FormMessage } from './form-message';
import { PairGrid } from './pair-grid';
import { Stage } from './stage';

export function AllocationPlanner({ assignmentId, view }: { assignmentId: string; view: AllocationView }) {
  const router = useRouter();
  const [chosen, setChosen] = useState(() => view.markers.map((marker) => marker.id));
  const [plan, setPlan] = useState<AllocationPreview | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [done, setDone] = useState('');
  const [isSending, setIsSending] = useState(false);

  const params = { path: { id: assignmentId } };
  const added = new Map(plan?.added.map((entry) => [entry.markerId, entry.count]));
  const most = Math.max(1, ...view.markers.map((marker) => marker.assigned + (added.get(marker.id) ?? 0)));
  const canPlan = view.unassigned > 0;

  function toggle(id: string) {
    setChosen(chosen.includes(id) ? chosen.filter((other) => other !== id) : [...chosen, id]);
    setPlan(null);
  }

  async function makePlan() {
    if (chosen.length < 2) {
      setMessage('Choose at least two markers.');
      return;
    }
    setIsSending(true);
    setMessage(null);
    setDone('');
    const sent = await send(api.POST('/api/assignments/{id}/allocation/preview', { params, body: { markerIds: chosen } }));
    setIsSending(false);
    if (sent.ok) setPlan(sent.data);
    else setMessage(sent.message);
  }

  async function store() {
    if (!plan) return;
    setIsSending(true);
    setMessage(null);
    const { seed, hash, submissions } = plan;
    const sent = await send(
      api.POST('/api/assignments/{id}/allocation', { params, body: { markerIds: chosen, seed, hash } }),
    );
    setIsSending(false);
    setPlan(null);
    if (sent.ok) setDone(`${amount(submissions, 'submission')} assigned.`);
    else setMessage(sent.message);
    router.refresh();
  }

  return (
    <>
      <Stage waits={canPlan}>
        <section aria-labelledby="plan">
          <h2 id="plan" className="loud-long">
            {plan ? 'The plan' : canPlan ? `${amount(view.unassigned, 'submission')} without markers` : 'Every submission has two markers'}
          </h2>
          <p className="mt-5 max-w-prose text-lg">
            {plan ? (
              <>
                {amount(plan.submissions, 'submission')}, two markers each. Everyone chosen gets{' '}
                <strong>{spread(plan.added.map((entry) => entry.count))}</strong> more, and ends with{' '}
                <strong>{spread(view.markers.filter((marker) => chosen.includes(marker.id)).map((marker) => marker.assigned + added.get(marker.id)!))}</strong>.
              </>
            ) : canPlan ? (
              'A plan gives each submission two different people, keeps the work even, and lets everyone meet as many others as possible. You see it before anything is stored.'
            ) : (
              'New submissions appear here as soon as they are added or imported.'
            )}
          </p>
          {message && (
            <div className="mt-4 max-w-prose">
              <FormMessage message={message} />
            </div>
          )}
          {canPlan && (
            <div className="mt-6 flex flex-wrap gap-3">
              {plan && (
                <button type="button" className="button min-h-14 text-lg" onClick={store} disabled={isSending}>
                  Assign {amount(plan.submissions, 'submission')}
                </button>
              )}
              <button
                type="button"
                className={`button min-h-14 text-lg ${plan ? 'button-plain' : ''}`}
                onClick={makePlan}
                disabled={isSending}
              >
                {plan ? 'Make another plan' : 'Make a plan'}
              </button>
            </div>
          )}
          <p role="status" className={done ? 'mt-5 text-lg font-bold' : 'sr-only'}>
            {done || (plan ? 'The plan is ready.' : '')}
          </p>
        </section>
      </Stage>

      <div className="page grid items-start gap-x-14 gap-y-12 py-10 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section aria-labelledby="work" className="min-w-0">
          <h2 id="work" className="text-2xl font-extrabold">
            Who marks, and how much
          </h2>
          <ul className="mt-3 flex flex-wrap gap-x-5 text-sm" aria-hidden="true">
            <li className="flex items-center gap-2">
              <span className="h-3.5 w-6 bg-ink" /> assigned now
            </li>
            {plan && (
              <li className="flex items-center gap-2">
                <span className="h-3.5 w-6 border-2 border-ink bg-highlight" /> added by this plan
              </li>
            )}
          </ul>
          <fieldset className="mt-3">
            <legend className="sr-only">Markers for the plan</legend>
            <ul className="divide-y divide-rule">
              {view.markers.map((marker) => {
                const extra = added.get(marker.id) ?? 0;
                return (
                  <li key={marker.id}>
                    <label className="grid min-h-16 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 py-3">
                      {canPlan && (
                        <input
                          type="checkbox"
                          className="size-6 accent-ink"
                          checked={chosen.includes(marker.id)}
                          onChange={() => toggle(marker.id)}
                        />
                      )}
                      <span className={canPlan ? '' : 'col-span-2'}>
                        <span className="flex flex-wrap items-baseline justify-between gap-x-4">
                          <span className="text-lg font-bold">{marker.name}</span>
                          <span>
                            <span className="marks">{marker.assigned}</span> now
                            {extra > 0 && (
                              <>
                                , <span className="marks">{extra}</span> more
                              </>
                            )}
                          </span>
                        </span>
                        <span className="mt-1.5 flex h-6" aria-hidden="true">
                          <span className="bg-ink" style={{ width: `${(marker.assigned / most) * 100}%` }} />
                          <span
                            className="grows border-2 border-ink bg-highlight"
                            style={{ width: `${(extra / most) * 100}%` }}
                            hidden={extra === 0}
                          />
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        </section>
        <Pairs pairs={plan?.pairs ?? view.pairs} view={view} chosen={chosen} isPlan={plan !== null} />
      </div>
    </>
  );
}

function Pairs({ pairs, view, chosen, isPlan }: { pairs: PairCount[]; view: AllocationView; chosen: string[]; isPlan: boolean }) {
  const involved = new Set(pairs.flatMap((pair) => [pair.first, pair.second]));
  const markers = view.markers.filter((marker) => involved.has(marker.id) || (isPlan && chosen.includes(marker.id)));
  if (pairs.length === 0) return null;
  return (
    <section aria-labelledby="pairs" className="min-w-0">
      <h2 id="pairs" className="text-2xl font-extrabold">
        {isPlan ? 'Who would share work with whom' : 'Who shares work with whom'}
      </h2>
      <p className="mt-3 mb-5 max-w-prose">
        The number is how many submissions two people both mark. Black is far more than an even share, and white is none.
        Marker analysis can compare two people only through work that they share, directly or through others.
      </p>
      <PairGrid markers={markers} pairs={pairs} />
    </section>
  );
}
