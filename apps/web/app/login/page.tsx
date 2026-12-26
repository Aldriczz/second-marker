import type { Metadata } from 'next';
import { connection } from 'next/server';
import { LoginForm } from '@/components/login-form';
import { BigRuler } from '@/components/ruler';
import { TopBar } from '@/components/top-bar';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage() {
  // Read when the page is requested, so one image can run with and without the demo accounts.
  await connection();
  const isDemo = process.env.DEMO === 'true';
  return (
    <>
      <TopBar />
      <main className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] items-start gap-10 px-4 py-8 md:grid-cols-[minmax(0,1fr)_22rem] md:py-16 lg:gap-20 lg:px-8">
        <div>
          <h1 className="text-2xl font-bold">Second Marker</h1>
          <p className="mt-3 max-w-[38ch] text-lg text-soft">
            Two people mark the same work without seeing each other. This shows where they disagree,
            before the results go out.
          </p>
          {/* The same drawing as on the page where two marks are compared. */}
          <figure className="mt-8 md:mt-12">
            <figcaption className="mb-4 text-sm text-soft">An example: two marks for one report, 14 points apart</figcaption>
            <BigRuler
              first={{ name: 'First marker', points: 78 }}
              second={{ name: 'Second marker', points: 64 }}
              max={100}
              tolerance={8}
            />
          </figure>
        </div>
        <LoginForm isDemo={isDemo} />
      </main>
    </>
  );
}
