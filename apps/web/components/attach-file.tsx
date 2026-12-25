'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, send } from '@/lib/send';
import { sendFile } from '@/lib/upload';

const TYPES = ['application/pdf', 'image/png', 'image/jpeg'] as const;
const isAllowed = (type: string): type is (typeof TYPES)[number] => (TYPES as readonly string[]).includes(type);

interface Props {
  submissionId: string;
  reference: string;
  hasFile: boolean;
}

/** One PDF or picture for a submission that nobody marks yet. */
export function AttachFile({ submissionId, reference, hasFile }: Props) {
  const router = useRouter();
  const [isSending, setIsSending] = useState(false);
  const [message, setMessage] = useState('');

  async function attach(file: File): Promise<string> {
    if (!isAllowed(file.type)) return 'Choose a PDF, a PNG or a JPEG.';
    const params = { path: { id: submissionId } };
    const body = { type: file.type, size: file.size };
    const started = await send(api.POST('/api/submissions/{id}/file-uploads', { params, body }));
    if (!started.ok) return started.message;
    const sent = await sendFile(started.data, file);
    if (!sent.ok) return sent.message;
    const done = await send(api.PUT('/api/submissions/{id}/file', { params, body: { uploadId: started.data.id } }));
    return done.ok ? '' : done.message;
  }

  async function choose(field: HTMLInputElement) {
    const file = field.files?.[0];
    if (!file) return;
    setMessage('');
    setIsSending(true);
    setMessage(await attach(file));
    setIsSending(false);
    // So that choosing the same file again is a change.
    field.value = '';
    router.refresh();
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-x-3">
      <label className="inline-flex min-h-11 cursor-pointer items-center underline decoration-edge underline-offset-4 focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-ink hover:decoration-ink">
        {isSending ? 'Sending' : hasFile ? 'Replace file' : 'Add a file'}
        <span className="sr-only"> for {reference}, PDF, PNG or JPEG up to 10 MB</span>
        <input
          type="file"
          accept={TYPES.join()}
          disabled={isSending}
          className="sr-only"
          onChange={(event) => void choose(event.target)}
        />
      </label>
      <span role="status" className="font-semibold whitespace-normal">
        {message}
      </span>
    </span>
  );
}
