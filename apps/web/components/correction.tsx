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
    <details key={finalMark.decidedAt} className="mt-2">
      <summary className="inline-flex min-h-11 cursor-pointer items-center underline decoration-edge underline-offset-4 hover:decoration-ink">
        Correct this final mark
      </summary>
      <DecisionForm submissionId={submissionId} average={average} maxTotal={maxTotal} previous={finalMark.points} />
    </details>
  );
}
