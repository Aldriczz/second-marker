import type { Metadata } from 'next';
import { AssignmentForm } from '@/components/assignment-form';
import { Print } from '@/components/print';
import { Stage } from '@/components/stage';
import { api, read } from '@/lib/api';

export const metadata: Metadata = { title: 'New assignment' };

export default async function NewAssignmentPage() {
  // Turns a marker away before they fill in a form that the API would refuse.
  await read(api.GET('/api/assignments'));
  return (
    <>
      <Stage>
        <h1 className="loud">New assignment</h1>
      </Stage>
      <div className="page grid items-start gap-x-14 gap-y-12 py-10 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <AssignmentForm />
        <Examples />
      </div>
    </>
  );
}

const EXAMPLES = [
  { first: 70, second: 64, text: '6 points apart. The final mark is the average, 67.' },
  { first: 78, second: 62, text: '16 points apart, 8 more than allowed. The cut shows where the tolerance ends. You decide.' },
] as const;

/** What the tolerance does, in the drawing that the comparison uses later. */
function Examples() {
  return (
    <aside aria-labelledby="examples" className="border-t-4 border-ink pt-4">
      <h2 id="examples" className="text-xl font-bold">
        Example: a tolerance of 8
      </h2>
      <ul className="mt-5 grid gap-x-10 gap-y-8 md:grid-cols-2 xl:grid-cols-1">
        {EXAMPLES.map(({ first, second, text }) => (
          <li key={first}>
            <p className="flex items-baseline gap-2">
              <span className="marks text-2xl text-pen-1">{first}</span> First mark
            </p>
            <Print first={first} second={second} max={100} tolerance={8} className="my-1.5 h-16 bg-shade" />
            <p className="flex items-baseline gap-2">
              <span className="marks text-2xl text-pen-2">{second}</span> Second mark
            </p>
            <p className="mt-2">{text}</p>
          </li>
        ))}
      </ul>
    </aside>
  );
}
