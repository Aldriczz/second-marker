import Link from 'next/link';
import type { ReactNode } from 'react';
import { LiveRefresh } from '@/components/live-refresh';
import { NavLink } from '@/components/nav-link';
import { SessionGuard } from '@/components/session-guard';
import { SignOutButton } from '@/components/sign-out-button';
import { api, read } from '@/lib/api';

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await read(api.GET('/api/auth/me'));
  const isCoordinator = user.role === 'coordinator';
  return (
    <>
      <SessionGuard userId={user.id} />
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:bg-sheet focus:p-3"
      >
        Skip to content
      </a>
      <header className="border-b border-ink bg-ink text-sheet">
        <div className="mx-auto flex max-w-[86rem] flex-wrap items-center gap-x-6 px-4 lg:px-8">
          <p className="py-2 text-lg font-bold">Second Marker</p>
          <nav aria-label="Main" className="flex gap-x-6">
            {isCoordinator ? (
              <>
                <NavLink href="/assignments">Assignments</NavLink>
                <NavLink href="/people">People</NavLink>
              </>
            ) : (
              <NavLink href="/queue">My marking</NavLink>
            )}
          </nav>
          <div className="ml-auto flex items-center gap-4">
            <LiveRefresh />
            <Link href="/account" className="inline-flex min-h-11 items-center text-sm focus-visible:outline-sheet">
              <span className="sm:hidden">Account</span>
              <span className="hidden sm:inline">
                {user.name}, {user.role}
              </span>
            </Link>
            <SignOutButton userId={user.id} />
          </div>
        </div>
      </header>
      <main id="content" tabIndex={-1} className="mx-auto max-w-[86rem] px-4 py-5 outline-none lg:px-8">
        {children}
      </main>
    </>
  );
}
