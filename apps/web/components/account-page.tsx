import Link from 'next/link';
import type { ReactNode } from 'react';

/** The page around a form that is used without being signed in. */
export function AccountPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center gap-4 px-4 py-10">
      <Link href="/login" className="inline-flex min-h-11 items-center self-start font-bold">
        Second Marker
      </Link>
      <h1 className="text-xl font-bold">{title}</h1>
      {children}
    </main>
  );
}
