import Link from 'next/link';
import type { ReactNode } from 'react';
import { Print } from './print';
import { Stage } from './stage';
import { TopBar } from './top-bar';

/** The page around a form that is used without being signed in. */
export function AccountPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <TopBar>
        <Link href="/login" className="inline-flex min-h-12 items-center text-lg font-extrabold tracking-tight no-underline hover:underline">
          Second Marker
        </Link>
      </TopBar>
      <main>
        <Stage bleed={<Print first={100} second={100} max={100} className="h-10" />}>
          <h1 className="loud-long max-w-[14ch] sm:py-4">{title}</h1>
        </Stage>
        <div className="page py-8 sm:py-10">
          <div className="grid max-w-lg gap-5">{children}</div>
        </div>
      </main>
    </>
  );
}
