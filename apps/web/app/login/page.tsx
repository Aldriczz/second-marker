import type { Metadata } from 'next';
import { connection } from 'next/server';
import { LoginForm } from '@/components/login-form';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage() {
  // Read when the page is requested, so one image can run with and without the demo accounts.
  await connection();
  const isDemo = process.env.DEMO === 'true';
  return (
    <main className="mx-auto grid min-h-dvh max-w-4xl grid-cols-[minmax(0,1fr)] content-center gap-8 px-4 py-10 md:grid-cols-[1fr_22rem] md:gap-16">
      <div className="md:pt-6">
        <h1 className="text-2xl font-bold">Second Marker</h1>
        <p className="mt-3 max-w-[38ch] text-lg text-soft">
          Two people mark the same work without seeing each other. This shows where they disagree,
          before the results go out.
        </p>
        <TwoPens />
      </div>
      <LoginForm isDemo={isDemo} />
    </main>
  );
}

/** The same drawing as on the comparison screen: first mark above the line, second below. */
function TwoPens() {
  return (
    <svg viewBox="0 0 320 70" className="mt-8 w-full max-w-sm" aria-hidden="true">
      <rect x="150" y="30" width="26" height="10" className="fill-rule" />
      <rect x="176" y="30" width="54" height="10" className="fill-highlight" />
      <line x1="0" y1="35" x2="320" y2="35" className="stroke-ink" strokeWidth="1.5" />
      {Array.from({ length: 11 }, (_, i) => (
        <line key={i} x1={1 + i * 31.8} x2={1 + i * 31.8} y1="31" y2="39" className="stroke-edge" />
      ))}
      <line x1="230" x2="230" y1="4" y2="35" className="stroke-pen-1" strokeWidth="5" />
      <line x1="150" x2="150" y1="35" y2="66" className="stroke-pen-2" strokeWidth="5" />
    </svg>
  );
}
