'use client';

import { useState } from 'react';
import { api, send } from '@/lib/send';

export function InviteAgainButton({ personId, name }: { personId: string; name: string }) {
  const [text, setText] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);

  async function sendAgain() {
    setIsSending(true);
    const sent = await send(api.POST('/api/people/{id}/invitation', { params: { path: { id: personId } } }));
    setIsSending(false);
    setText(sent.ok ? 'Sent. The older link no longer works.' : sent.message);
  }

  return (
    <div className="flex flex-wrap items-center gap-x-4">
      <button type="button" className="button button-plain" onClick={sendAgain} disabled={isSending}>
        {isSending ? 'Sending' : 'Send again'}
        <span className="sr-only"> to {name}</span>
      </button>
      <span role="status" className="text-sm">
        {text}
      </span>
    </div>
  );
}
