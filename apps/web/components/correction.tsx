import type { FinalMark } from '@contract';
import { DecisionForm } from './decision-form';

interface CorrectionProps {
  submissionId: string;
  finalMark: FinalMark;
  average: number;
  maxTotal: number;
}

/** Closed until somebody needs it, because a correction is rare and a wrong click must not start one. */
export function Correction({ submissionId, finalMark, average, maxTotal }: CorrectionProps) {
  return (
    // A stored correction makes a new form, closed and empty.
    <details key={finalMark.decidedAt} className="mt-3">
      <summary className="mb-2 inline-flex min-h-11 items-center underline decoration-edge decoration-2 underline-offset-4 hover:decoration-sheet">
        Correct this final mark
      </summary>
      <DecisionForm submissionId={submissionId} average={average} maxTotal={maxTotal} previous={finalMark.points} />
    </details>
  );
}
