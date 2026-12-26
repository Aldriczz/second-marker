'use client';

import { useState, type SubmitEvent } from 'react';
import { api, send } from '@/lib/send';
import { FormMessage } from './form-message';

export function ForgotPasswordForm({ isDemo }: { isDemo: boolean }) {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [askedFor, setAskedFor] = useState<string | null>(null);

  async function ask(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSending(true);
    setMessage(null);
    const sent = await send(api.POST('/api/auth/password-reset-requests', { body: { email } }));
    setIsSending(false);
    if (sent.ok) setAskedFor(email);
    else setMessage(sent.message);
  }

  return (
    <div className="sheet">
      <form onSubmit={ask} className="grid gap-4 p-5 sm:p-6">
        <div>
          <label className="label" htmlFor="email">
            Email
          </label>
          <input
            id="email"
            type="email"
            autoComplete="username"
            required
            maxLength={254}
            className="field"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>
        <FormMessage message={message} />
        <button type="submit" className="button" disabled={isSending}>
          {isSending ? 'Asking' : 'Send me a link'}
        </button>
        <div role="status">
          {askedFor && (
            <p>
              If {askedFor} has an account, a mail with a link is on its way. The link works for one hour. Look in the
              spam folder too, and ask again after five minutes if nothing came.
            </p>
          )}
        </div>
      </form>
      {isDemo && (
        <p className="border-t border-rule bg-shade p-5 text-sm sm:px-6 text-soft">
          The demo sends no mail. It writes a text file into the folder <span className="marks">outbox</span>, next to
          the code.
        </p>
      )}
    </div>
  );
}
