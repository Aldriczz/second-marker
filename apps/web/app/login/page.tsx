import type { Metadata } from 'next';
import { connection } from 'next/server';
import { LoginForm } from '@/components/login-form';
import { BigPrint } from '@/components/print';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage() {
  // Read when the page is requested, so one image can run with and without the demo accounts.
  await connection();
  const isDemo = process.env.DEMO === 'true';
  return (
    <main className="grid min-h-dvh grid-cols-[minmax(0,1fr)] md:grid-cols-[minmax(0,1fr)_23rem] lg:grid-cols-[minmax(0,1fr)_28rem]">
      <div className="stage stage-waits flex flex-col justify-between gap-y-8 py-6 lg:py-10">
        <div className="px-4 sm:px-8 lg:px-10">
          <h1 className="loud">Second Marker</h1>
          <p className="mt-5 max-w-[34ch] text-lg font-bold sm:text-xl">
            Two people mark the same work without seeing each other. This shows where they disagree, before the
            results go out.
          </p>
        </div>
        {/* The same drawing as on the page where two marks are compared. */}
        <figure>
          <BigPrint
            first={{ name: 'First marker', points: 78 }}
            second={{ name: 'Second marker', points: 64 }}
            max={100}
            tolerance={8}
          />
          <figcaption className="mt-3 max-w-prose px-4 sm:px-8 lg:px-10">
            An example: the same work, marked twice, 14 points apart.
          </figcaption>
        </figure>
      </div>
      <div className="flex flex-col justify-center px-4 py-8 sm:px-8 lg:px-10">
        <LoginForm isDemo={isDemo} />
      </div>
    </main>
  );
}
