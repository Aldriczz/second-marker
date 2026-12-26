import type { Metadata } from 'next';
import Link from 'next/link';
import { Notice } from '@/components/notice';
import { Progress } from '@/components/progress';
import { Stage } from '@/components/stage';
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
  const waiting = assignments.reduce((sum, { progress }) => sum + progress.review, 0);
  return (
    <>
      <Stage waits={waiting > 0}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-xl font-bold">Assignments</h1>
          <Link href="/assignments/new" className="button">
            New assignment
          </Link>
        </div>
        <p className="loud mt-4 pb-2">
          {waiting === 0 ? 'Nothing needs your decision' : `${waiting.toLocaleString('en-GB')} ${waiting === 1 ? 'needs' : 'need'} your decision`}
        </p>
      </Stage>
      <ul className="page divide-y-2 divide-ink pb-10">
        {assignments.map(({ id, title, course, tolerance, progress }) => (
          <li key={id} className="grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-4 py-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-center">
            <div>
              <h2 className="text-2xl font-extrabold">
                <Link href={`/assignments/${id}`} className="thumb decoration-4">
                  {title}
                </Link>
              </h2>
              <p className="mt-2">
                {course}, tolerance {tolerance}
              </p>
            </div>
            <Progress progress={progress} />
          </li>
        ))}
      </ul>
    </>
  );
}
