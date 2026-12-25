'use client';

import { useState, type SubmitEvent } from 'react';
import { api, send } from '@/lib/send';
import { FormMessage } from './form-message';
import { NEW_PASSWORD_HINT, PasswordField } from './password-field';

export function ChangePasswordForm() {
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [isDone, setIsDone] = useState(false);

  async function change(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSending(true);
    setIsDone(false);
    setMessage(null);
    const sent = await send(api.POST('/api/auth/password', { body: { current, password } }));
    setIsSending(false);
    if (!sent.ok) {
      setMessage(sent.message);
      return;
    }
    setCurrent('');
    setPassword('');
    setIsDone(true);
  }

  return (
    <form onSubmit={change} className="sheet grid max-w-md gap-4 p-5">
      <PasswordField label="Present password" value={current} onChange={setCurrent} autoComplete="current-password" />
      <PasswordField
        label="New password"
        value={password}
        onChange={setPassword}
        autoComplete="new-password"
        hint={NEW_PASSWORD_HINT}
      />
      <FormMessage message={message} />
      <button type="submit" className="button" disabled={isSending}>
        {isSending ? 'Changing' : 'Change password'}
      </button>
      <p role="status">{isDone && 'Your password is changed. You were signed out on every other device.'}</p>
    </form>
  );
}
