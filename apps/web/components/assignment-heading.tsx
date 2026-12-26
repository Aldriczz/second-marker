import Link from 'next/link';
import type { ReactNode } from 'react';
import { NavLink } from './nav-link';

interface AssignmentHeadingProps {
  id: string;
  course: string;
  title: string;
  children?: ReactNode;
}

/** The name of the assignment and the four things a coordinator does with it, on each of its pages. */
export function AssignmentHeading({ id, course, title, children }: AssignmentHeadingProps) {
  return (
    <div>
      <p className="text-sm text-soft">
        <Link href="/assignments" className="thumb">
          Assignments
        </Link>, {course}
      </p>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <h1 className="mt-1 text-xl font-bold">{title}</h1>
        {children}
      </div>
      <nav aria-label="Assignment" className="mt-2 flex flex-wrap gap-x-2.5 border-b border-edge text-sm min-[22rem]:gap-x-4 sm:gap-x-7 sm:text-base">
        <NavLink href={`/assignments/${id}`} tone="light">
          Marks
        </NavLink>
        <NavLink href={`/assignments/${id}/import`} tone="light">
          Import
        </NavLink>
        <NavLink href={`/assignments/${id}/allocation`} tone="light">
          Allocation
        </NavLink>
        <NavLink href={`/assignments/${id}/analysis`} tone="light">
          Marker analysis
        </NavLink>
      </nav>
    </div>
  );
}
