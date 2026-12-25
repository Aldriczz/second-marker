import type { Metadata } from 'next';
import { AssignmentForm } from '@/components/assignment-form';
import { api, read } from '@/lib/api';

export const metadata: Metadata = { title: 'New assignment' };

export default async function NewAssignmentPage() {
  // Turns a marker away before they fill in a form that the API would refuse.
  await read(api.GET('/api/assignments'));
  return (
    <>
      <h1 className="text-xl font-bold">New assignment</h1>
      <AssignmentForm />
    </>
  );
}
