'use client';

import Link from 'next/link';
import { useState, type SubmitEvent } from 'react';
import { api, send } from '@/lib/send';
import { FormMessage } from './form-message';
import { NEW_PASSWORD_HINT, PasswordField } from './password-field';

export function SetPasswordForm() {
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [isDone, setIsDone] = useState(false);

  async function store(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    // Behind the #, so the browser has not sent it to any server until now.
    const token = window.location.hash.slice(1);
    if (!token) {
      setMessage('This address is not complete. Open the link from the mail again.');
      return;
    }
    setIsSending(true);
    setMessage(null);
    const sent = await send(api.POST('/api/auth/password-resets', { body: { token, password } }));
    setIsSending(false);
    if (sent.ok) setIsDone(true);
    else setMessage(sent.message);
  }

  if (isDone) {
    return (
      <div className="sheet grid gap-4 p-5 sm:p-6" role="status">
        <p>Your password is stored. If you were signed in somewhere else, that has ended.</p>
        <Link href="/login" className="button">
          Go to the sign-in page
        </Link>
      </div>
    );
  }
  return (
    <form onSubmit={store} className="sheet grid gap-4 p-5 sm:p-6">
      <PasswordField
        label="New password"
        value={password}
        onChange={setPassword}
        autoComplete="new-password"
        hint={NEW_PASSWORD_HINT}
      />
      <FormMessage message={message} />
      <button type="submit" className="button" disabled={isSending}>
        {isSending ? 'Storing' : 'Store password'}
      </button>
      <p className="text-sm">
        <Link href="/forgot-password" className="inline-flex min-h-11 items-center">
          Ask for a new link
        </Link>
      </p>
    </form>
  );
}
