import type { Metadata } from 'next';
import { AllocationPlanner } from '@/components/allocation-planner';
import { AssignmentHeading } from '@/components/assignment-heading';
import { api, read } from '@/lib/api';

export const metadata: Metadata = { title: 'Allocation' };

export default async function AllocationPage({ params }: PageProps<'/assignments/[id]/allocation'>) {
  const { id } = await params;
  const view = await read(api.GET('/api/assignments/{id}/allocation', { params: { path: { id } } }));
  return (
    <>
      <AssignmentHeading id={id} course={view.course} title={view.assignmentTitle} />
      <AllocationPlanner assignmentId={id} view={view} />
    </>
  );
}
