import type { Metadata } from 'next';
import { AssignmentForm } from '@/components/assignment-form';
import { Ruler } from '@/components/ruler';
import { api, read } from '@/lib/api';

export const metadata: Metadata = { title: 'New assignment' };

export default async function NewAssignmentPage() {
  // Turns a marker away before they fill in a form that the API would refuse.
  await read(api.GET('/api/assignments'));
  return (
    <>
      <h1 className="text-2xl font-bold">New assignment</h1>
      <div className="mt-6 grid items-start gap-x-10 gap-y-10 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <AssignmentForm />
        <Examples />
      </div>
    </>
  );
}

const EXAMPLES = [
  { first: 70, second: 64, text: '6 points apart. The final mark is the average, 67.' },
  { first: 78, second: 62, text: '16 points apart, 8 more than allowed. You decide.' },
] as const;

/** What the tolerance does, in the drawing that the comparison uses later. */
function Examples() {
  return (
    <aside aria-labelledby="examples" className="xl:mt-2">
      <h2 id="examples" className="text-lg font-bold">
        Example: a tolerance of 8
      </h2>
      <ul className="sheet mt-3 grid gap-x-10 gap-y-6 p-4 sm:p-6 md:grid-cols-2 xl:grid-cols-1">
        {EXAMPLES.map(({ first, second, text }) => (
          <li key={first}>
            <p className="flex justify-between text-sm">
              <span>
                First mark <span className="marks text-pen-1">{first}</span>
              </span>
              <span>
                Second mark <span className="marks text-pen-2">{second}</span>
              </span>
            </p>
            <Ruler first={first} second={second} max={100} tolerance={8} tickEvery={10} />
            <p className="text-sm text-soft">{text}</p>
          </li>
        ))}
      </ul>
    </aside>
  );
}
