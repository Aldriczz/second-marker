/** The API checks who asks, and sends the browser to an address that works for one minute. */
export function FileLink({ submissionId, reference }: { submissionId: string; reference: string }) {
  return (
    <a
      href={`/api/submissions/${submissionId}/file`}
      target="_blank"
      rel="noreferrer"
      className="inline-flex min-h-11 items-center"
    >
      Open the file
      <span className="sr-only"> of {reference} in a new tab</span>
    </a>
  );
}
