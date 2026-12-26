import { Print } from '@/components/print';
import { Stage } from '@/components/stage';

/** Only for a page that takes a moment: a short wait shows nothing, so quick pages do not flash. */
export default function Loading() {
  return (
    <div role="status" className="flex flex-1 flex-col motion-safe:animate-[appear_200ms_250ms_backwards]">
      <Stage tall bleed={<Print first={60} second={60} max={100} className="meets mb-6 h-28 sm:mb-10 sm:h-40" />}>
        <h1 className="loud-long py-4 sm:py-10">Loading the marks</h1>
      </Stage>
    </div>
  );
}
