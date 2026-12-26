'use client';

import Link from 'next/link';
import { useState, type SubmitEvent } from 'react';
import { api, send } from '@/lib/send';
import { FormMessage } from './form-message';

const DEMO_ACCOUNTS = [
  { email: 'ratna@example.com', role: 'Coordinator' },
  { email: 'nadia@example.com', role: 'Marker' },
  { email: 'bram@example.com', role: 'Marker' },
];
const DEMO_PASSWORD = 'demo-password';

export function LoginForm({ isDemo }: { isDemo: boolean }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);

  async function signIn(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSending(true);
    setMessage(null);
    const sent = await send(api.POST('/api/auth/login', { body: { email, password } }));
    if (sent.ok) {
      // A full page load, so nothing that was cached before signing in is shown.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign('/');
      return;
    }
    setMessage(sent.message);
    setIsSending(false);
  }

  return (
    <div className="sheet">
      <form onSubmit={signIn} className="grid gap-4 p-5 pb-3 sm:p-6 sm:pb-3">
        <div>
          <label className="label" htmlFor="email">
            Email
          </label>
          <input
            id="email"
            type="email"
            autoComplete="username"
            required
            className="field"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>
        <div>
          <label className="label" htmlFor="password">
            Password
          </label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            required
            className="field"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>
        <FormMessage message={message} />
        <button type="submit" className="button" disabled={isSending}>
          {isSending ? 'Signing in' : 'Sign in'}
        </button>
        <p className="text-sm">
          <Link href="/forgot-password" className="inline-flex min-h-11 items-center">
            Forgot your password?
          </Link>
        </p>
      </form>
      {isDemo && (
        <section className="border-t border-rule bg-shade p-5 sm:p-6" aria-labelledby="demo-accounts">
          <h2 id="demo-accounts" className="font-semibold">
            Demo accounts
          </h2>
          <p className="mt-1 text-sm text-soft">
            Invented people and invented student work. Choose one to fill in the form.
          </p>
          <ul className="mt-3 grid gap-2">
            {DEMO_ACCOUNTS.map((account) => (
              <li key={account.email}>
                <button
                  type="button"
                  className="button button-plain w-full flex-wrap justify-between! gap-x-4 py-1 font-normal!"
                  onClick={() => {
                    setEmail(account.email);
                    setPassword(DEMO_PASSWORD);
                  }}
                >
                  <span className="min-w-0 wrap-anywhere">{account.email}</span>
                  <span className="text-sm text-soft">{account.role}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
