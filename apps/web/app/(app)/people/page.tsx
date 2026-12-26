import type { Metadata } from 'next';
import { InviteAgainButton } from '@/components/invite-again-button';
import { InviteForm } from '@/components/invite-form';
import { api, read } from '@/lib/api';

export const metadata: Metadata = { title: 'People' };

export default async function PeoplePage() {
  const people = await read(api.GET('/api/people'));
  const waiting = people.filter((person) => person.state === 'invited').length;
  return (
    <div className="grid items-start gap-x-8 gap-y-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <section className="min-w-0" aria-labelledby="people">
        <h1 id="people" className="text-2xl font-bold">
          People
        </h1>
        <p className="mt-2 text-soft">
          {waiting === 0
            ? 'Everybody has accepted the invitation.'
            : `${waiting} of ${people.length} ${waiting === 1 ? 'has' : 'have'} not accepted the invitation yet.`}
        </p>
        <ul className="sheet mt-5 divide-y divide-rule">
          {people.map((person) => (
            <li
              key={person.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 px-4 py-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_7rem] sm:px-6"
            >
              <p className="font-semibold break-words">{person.name}</p>
              <p className="break-words text-soft max-sm:order-1 max-sm:col-span-2">{person.email}</p>
              <p className="text-sm capitalize sm:text-right">{person.role}</p>
              {person.state === 'invited' && (
                <div className="col-span-2 mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 max-sm:order-2 sm:col-span-3">
                  <span className="highlight text-sm">Has not accepted yet</span>
                  <InviteAgainButton personId={person.id} name={person.name} />
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="invite" className="min-w-0">
        <h2 id="invite" className="mb-3 text-lg font-bold lg:mt-2">
          Invite somebody
        </h2>
        <InviteForm />
      </section>
    </div>
  );
}
