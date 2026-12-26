import type { Metadata } from 'next';
import { InviteAgainButton } from '@/components/invite-again-button';
import { InviteForm } from '@/components/invite-form';
import { Stage } from '@/components/stage';
import { api, read } from '@/lib/api';

export const metadata: Metadata = { title: 'People' };

export default async function PeoplePage() {
  const people = await read(api.GET('/api/people'));
  const waiting = people.filter((person) => person.state === 'invited').length;
  return (
    <>
      <Stage>
        <h1 className="loud">People</h1>
        <p className="mt-4 text-lg">
          {waiting === 0
            ? 'Everybody has accepted the invitation.'
            : `${waiting} of ${people.length} ${waiting === 1 ? 'has' : 'have'} not accepted the invitation yet.`}
        </p>
      </Stage>
      <div className="page grid items-start gap-x-14 gap-y-12 pb-16 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <ul className="divide-y-2 divide-ink border-b-2 border-ink">
          {people.map((person) => (
            <li
              key={person.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6 gap-y-1 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_6.5rem]"
            >
              <p className="text-xl font-bold break-words">{person.name}</p>
              <p className="break-words max-sm:order-1 max-sm:col-span-2">{person.email}</p>
              <p className="capitalize sm:text-right">{person.role}</p>
              {person.state === 'invited' && (
                <div className="col-span-2 mt-2 flex flex-wrap items-center gap-x-5 gap-y-2 max-sm:order-2 sm:col-span-3">
                  <span className="highlight ml-0 font-bold">Has not accepted yet</span>
                  <InviteAgainButton personId={person.id} name={person.name} />
                </div>
              )}
            </li>
          ))}
        </ul>
        <section aria-labelledby="invite" className="min-w-0 lg:pt-5">
          <h2 id="invite" className="mb-5 text-2xl font-extrabold">
            Invite somebody
          </h2>
          <InviteForm />
        </section>
      </div>
    </>
  );
}
