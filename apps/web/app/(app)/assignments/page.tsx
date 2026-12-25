import type { Metadata } from 'next';
import Link from 'next/link';
import { Progress } from '@/components/progress';
import { api, read } from '@/lib/api';

export const metadata: Metadata = { title: 'Assignments' };

export default async function AssignmentsPage() {
  const assignments = await read(api.GET('/api/assignments'));
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-xl font-bold">Assignments</h1>
        <Link href="/assignments/new" className="button">
          New assignment
        </Link>
      </div>
      {assignments.length === 0 ? (
        <p className="sheet mt-4 p-6 text-soft">
          You have no assignments yet. Start with a rubric and a tolerance, then add the submissions.
        </p>
      ) : (
        <ul className="sheet mt-4 divide-y divide-rule">
          {assignments.map((assignment) => (
            <li
              key={assignment.id}
              className="grid items-center gap-x-8 gap-y-3 p-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
            >
              <div>
                <h2 className="text-lg font-bold">
                  <Link href={`/assignments/${assignment.id}`} className="thumb">{assignment.title}</Link>
                </h2>
                <p className="text-sm text-soft">
                  {assignment.course}, tolerance {assignment.tolerance}
                </p>
              </div>
              <Progress progress={assignment.progress} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
