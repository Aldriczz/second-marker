import type { Metadata } from 'next';
import Link from 'next/link';
import { Notice } from '@/components/notice';
import { Progress } from '@/components/progress';
import { api, read } from '@/lib/api';

export const metadata: Metadata = { title: 'Assignments' };

export default async function AssignmentsPage() {
  const assignments = await read(api.GET('/api/assignments'));
  if (assignments.length === 0) {
    return (
      <Notice
        title="You have no assignments yet"
        action={
          <Link href="/assignments/new" className="button">
            New assignment
          </Link>
        }
      >
        <p>Start with a rubric and a tolerance, then add the submissions.</p>
      </Notice>
    );
  }
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">Assignments</h1>
        <Link href="/assignments/new" className="button">
          New assignment
        </Link>
      </div>
      <ul className="sheet mt-6 divide-y divide-rule">
        {assignments.map((assignment) => (
          <li
            key={assignment.id}
            className="grid items-center gap-x-10 gap-y-4 p-4 sm:p-6 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
          >
            <div>
              <h2 className="text-xl font-bold">
                <Link href={`/assignments/${assignment.id}`} className="thumb">
                  {assignment.title}
                </Link>
              </h2>
              <p className="mt-1 text-soft">
                {assignment.course}, tolerance {assignment.tolerance}
              </p>
            </div>
            <Progress progress={assignment.progress} />
          </li>
        ))}
      </ul>
    </>
  );
}
