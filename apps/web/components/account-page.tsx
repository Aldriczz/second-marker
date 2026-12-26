import Link from 'next/link';
import type { ReactNode } from 'react';
import { TopBar } from './top-bar';

/** The page around a form that is used without being signed in. */
export function AccountPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <TopBar>
        <Link href="/login" className="inline-flex min-h-12 items-center text-lg font-bold no-underline hover:underline focus-visible:outline-sheet">
          Second Marker
        </Link>
      </TopBar>
      <main className="mx-auto grid max-w-lg gap-4 px-4 py-10 sm:py-16">
        <h1 className="text-2xl font-bold">{title}</h1>
        {children}
      </main>
    </>
  );
}
