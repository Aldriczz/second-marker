'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { AllocationPreview, AllocationView, PairCount } from '@contract';
import { amount } from '@/lib/format';
import { spread } from '@/lib/scale';
import { api, send } from '@/lib/send';
import { FormMessage } from './form-message';
import { PairGrid } from './pair-grid';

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
    <div className="mt-8 grid items-start gap-x-8 gap-y-10 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <section aria-labelledby="work" className="min-w-0">
        <h2 id="work" className="mb-3 text-lg font-bold md:mt-1.5">
          Who marks, and how much
        </h2>
        <fieldset className="sheet">
          <legend className="sr-only">Markers for the plan</legend>
          <ul className="divide-y divide-rule">
            {view.markers.map((marker) => {
              const extra = added.get(marker.id) ?? 0;
              return (
                <li key={marker.id}>
                  <label className="grid min-h-14 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 px-4 py-2">
                    {canPlan && (
                      <input
                        type="checkbox"
                        className="size-5 accent-ink"
                        checked={chosen.includes(marker.id)}
                        onChange={() => toggle(marker.id)}
                      />
                    )}
                    <span className={canPlan ? '' : 'col-span-2'}>
                      <span className="flex flex-wrap justify-between gap-x-4">
                        <span className="font-semibold">{marker.name}</span>
                        <span className="text-sm text-soft">
                          <span className="marks text-ink">{marker.assigned}</span> now
                          {extra > 0 && (
                            <>
                              , <span className="marks text-ink">{extra}</span> more
                            </>
                          )}
                        </span>
                      </span>
                      <span className="mt-1.5 flex h-3.5 gap-0.5" aria-hidden="true">
                        <span className="bg-ink" style={{ width: `${(marker.assigned / most) * 100}%` }} />
                        <span className="grows origin-left border border-ink bg-rule" style={{ width: `${(extra / most) * 100}%` }} hidden={extra === 0} />
                      </span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </fieldset>
        <ul className="mt-2 flex flex-wrap gap-x-5 text-sm" aria-hidden="true">
          <li className="flex items-center gap-2">
            <span className="h-2.5 w-5 bg-ink" /> assigned now
          </li>
          {plan && (
            <li className="flex items-center gap-2">
              <span className="h-2.5 w-5 border border-ink bg-rule" /> added by this plan
            </li>
          )}
        </ul>
      </section>

      <section aria-labelledby="plan" className="min-w-0">
        <h2 id="plan" className="mb-3 text-xl font-bold">
          {plan ? 'The plan' : canPlan ? `${amount(view.unassigned, 'submission')} without markers` : 'Every submission has two markers'}
        </h2>
        <div className="sheet grid gap-5 p-4 sm:p-6">
          {plan ? (
            <p>
              {amount(plan.submissions, 'submission')}, two markers each. Everyone chosen gets{' '}
              <strong>{spread(plan.added.map((entry) => entry.count))}</strong> more, and ends with{' '}
              <strong>{spread(view.markers.filter((marker) => chosen.includes(marker.id)).map((marker) => marker.assigned + added.get(marker.id)!))}</strong>.
            </p>
          ) : (
            <p className="text-soft">
              {canPlan
                ? 'A plan gives each submission two different people, keeps the work even, and lets everyone meet as many others as possible. You see it before anything is stored.'
                : 'New submissions appear here as soon as they are added or imported.'}
            </p>
          )}
          <FormMessage message={message} />
          {canPlan && (
            <div className="flex flex-wrap gap-3">
              {plan && (
                <button type="button" className="button" onClick={store} disabled={isSending}>
                  Assign {amount(plan.submissions, 'submission')}
                </button>
              )}
              <button type="button" className={`button ${plan ? 'button-plain' : ''}`} onClick={makePlan} disabled={isSending}>
                {plan ? 'Make another plan' : 'Make a plan'}
              </button>
            </div>
          )}
          <p role="status" className={done ? 'font-semibold' : 'sr-only'}>
            {done || (plan ? 'The plan is ready.' : '')}
          </p>
        </div>
        <Pairs pairs={plan?.pairs ?? view.pairs} view={view} chosen={chosen} isPlan={plan !== null} />
      </section>
    </div>
  );
}

function Pairs({ pairs, view, chosen, isPlan }: { pairs: PairCount[]; view: AllocationView; chosen: string[]; isPlan: boolean }) {
  const involved = new Set(pairs.flatMap((pair) => [pair.first, pair.second]));
  const markers = view.markers.filter((marker) => involved.has(marker.id) || (isPlan && chosen.includes(marker.id)));
  if (pairs.length === 0) return null;
  return (
    <>
      <h3 className="mt-10 mb-1 text-lg font-bold">{isPlan ? 'Who would share work with whom' : 'Who shares work with whom'}</h3>
      <p className="mb-3 text-sm text-soft">
        The number is how many submissions two people both mark. Black is far more than an even share. Marker analysis can compare two people
        only through work that they share, directly or through others.
      </p>
      <PairGrid markers={markers} pairs={pairs} />
    </>
  );
}
