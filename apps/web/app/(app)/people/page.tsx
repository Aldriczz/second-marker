import type { Metadata } from 'next';
import { InviteAgainButton } from '@/components/invite-again-button';
import { InviteForm } from '@/components/invite-form';
import { api, read } from '@/lib/api';

export const metadata: Metadata = { title: 'People' };

export default async function PeoplePage() {
  const people = await read(api.GET('/api/people'));
  const waiting = people.filter((person) => person.state === 'invited').length;
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <section className="min-w-0" aria-labelledby="people">
        <h1 id="people" className="text-xl font-bold">
          People
        </h1>
        <p className="mt-1 text-soft">
          {waiting === 0
            ? 'Everybody has accepted the invitation.'
            : `${waiting} of ${people.length} ${waiting === 1 ? 'has' : 'have'} not accepted the invitation yet.`}
        </p>
        <ul className="sheet mt-4 divide-y divide-rule">
          {people.map((person) => (
            <li key={person.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-2">
              <div className="min-w-0 flex-1 basis-60">
                <p className="font-semibold">{person.name}</p>
                <p className="text-sm break-words text-soft">{person.email}</p>
              </div>
              <p className="w-28 text-sm capitalize">{person.role}</p>
              {person.state === 'invited' && <InviteAgainButton personId={person.id} name={person.name} />}
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="invite" className="min-w-0">
        <h2 id="invite" className="mb-2 text-lg font-bold">
          Invite somebody
        </h2>
        <InviteForm />
      </section>
    </div>
  );
}
