import { NavLink } from './nav-link';

interface AssignmentHeadingProps {
  id: string;
  course: string;
  title: string;
}

/** The name of the assignment and the four things a coordinator does with it, on each of its pages. */
export function AssignmentHeading({ id, course, title }: AssignmentHeadingProps) {
  return (
    <div className="on-ink border-t border-edge">
      <div className="page flex flex-wrap items-end justify-between gap-x-10 pt-3">
        <div className="min-w-0 lg:pb-3">
          <h1 className="text-xl font-bold">{title}</h1>
          <p className="text-sm text-mist">{course}</p>
        </div>
        <nav aria-label="Assignment" className="flex flex-wrap gap-x-3 text-sm min-[24rem]:gap-x-4 sm:gap-x-7 sm:text-base">
          <NavLink href={`/assignments/${id}`}>Marks</NavLink>
          <NavLink href={`/assignments/${id}/import`}>Import</NavLink>
          <NavLink href={`/assignments/${id}/allocation`}>Allocation</NavLink>
          <NavLink href={`/assignments/${id}/analysis`}>Marker analysis</NavLink>
        </nav>
      </div>
    </div>
  );
}
