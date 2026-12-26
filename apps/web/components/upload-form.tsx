'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, type SubmitEvent } from 'react';
import { api, send } from '@/lib/send';
import { sendFile } from '@/lib/upload';
import { FormMessage } from './form-message';

const MAX_MEGABYTES = 20;

export function UploadForm({ assignmentId }: { assignmentId: string }) {
  const router = useRouter();
  const field = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [sentPercent, setSentPercent] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function upload(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) {
      setMessage('Choose a CSV file first.');
      field.current?.focus();
      return;
    }
    if (file.size > MAX_MEGABYTES * 1024 * 1024) {
      setMessage(`The file is larger than ${MAX_MEGABYTES} MB. Split it.`);
      return;
    }
    setMessage(null);
    setSentPercent(0);
    const problem = await importFile(file);
    setSentPercent(null);
    if (problem) {
      setMessage(problem);
      return;
    }
    setFile(null);
    if (field.current) field.current.value = '';
    router.refresh();
  }

  /** Returns what went wrong, or null. */
  async function importFile(chosen: File): Promise<string | null> {
    const params = { path: { id: assignmentId } };
    const body = { name: chosen.name, size: chosen.size };
    const started = await send(api.POST('/api/assignments/{id}/import-uploads', { params, body }));
    if (!started.ok) return started.message;
    const sent = await sendFile(started.data, chosen, setSentPercent);
    if (!sent.ok) return sent.message;
    const created = await send(
      api.POST('/api/assignments/{id}/imports', { params, body: { uploadId: started.data.id } }),
    );
    return created.ok ? null : created.message;
  }

  const isSending = sentPercent !== null;
  return (
    <form onSubmit={upload} noValidate className="sheet grid gap-4 p-4 sm:p-5">
      <div>
        <label className="label" htmlFor="file">
          CSV file
        </label>
        <input
          ref={field}
          id="file"
          type="file"
          accept=".csv,text/csv"
          aria-describedby="file-help"
          className="field file:mr-3 file:border-0 file:bg-transparent file:p-0 file:font-semibold file:underline"
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
        />
      </div>
      <div id="file-help" className="grid gap-2 text-sm text-soft">
        <p>The first line names the columns. Other columns, such as names, are not stored.</p>
        <pre className="marks overflow-x-auto border border-rule bg-shade px-3 py-2 text-ink" tabIndex={0} aria-label="Example of a file">
          {'reference,work\nS-041,"The first answer"\nS-042,"The second answer"'}
        </pre>
        <p>
          Up to {MAX_MEGABYTES} MB and 20,000 rows. Uploading a corrected file again is safe: what is already
          here stays as it is.
        </p>
      </div>
      <FormMessage message={message} />
      <button type="submit" className="button justify-self-start" disabled={isSending}>
        {isSending ? (sentPercent < 100 ? `Uploading, ${sentPercent}%` : 'Checking the file') : 'Upload and import'}
      </button>
    </form>
  );
}
