/** Only for a page that takes a moment: a short wait shows nothing, so quick pages do not flash. */
export default function Loading() {
  return (
    <div role="status" className="max-w-3xl motion-safe:animate-[appear_200ms_250ms_backwards]">
      <h1 className="text-xl font-bold">Loading the marks</h1>
      <div className="relative mt-5 h-6" aria-hidden="true">
        <div className="ruler-edge absolute inset-0 border-b-2 border-ink" />
        <div className="measuring absolute top-0 left-0 h-6 w-1.5 bg-ink" />
      </div>
    </div>
  );
}
