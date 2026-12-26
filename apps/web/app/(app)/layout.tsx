import Link from 'next/link';
import type { ReactNode } from 'react';
import { LiveRefresh } from '@/components/live-refresh';
import { NavLink } from '@/components/nav-link';
import { SessionGuard } from '@/components/session-guard';
import { SignOutButton } from '@/components/sign-out-button';
import { TopBar } from '@/components/top-bar';
import { api, read } from '@/lib/api';

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await read(api.GET('/api/auth/me'));
  const isCoordinator = user.role === 'coordinator';
  return (
    <>
      <SessionGuard userId={user.id} />
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:z-20 focus:bg-sheet focus:p-3"
      >
        Skip to content
      </a>
      <TopBar>
        <p className="pt-2 text-lg font-extrabold tracking-tight sm:py-2.5">Second Marker</p>
        {/* On a phone the state of the connection stands beside the name, and the links fill the second row. */}
        <div className="ml-auto has-[:empty]:absolute sm:order-1">
          <LiveRefresh />
        </div>
        <div className="flex w-full items-center gap-x-3.5 text-sm sm:w-auto sm:flex-1 sm:gap-x-7 sm:text-base">
          <nav aria-label="Main" className="flex gap-x-3.5 sm:gap-x-7">
            {isCoordinator ? (
              <>
                <NavLink href="/assignments" section={['/assignments/', '/submissions/']}>
                  Assignments
                </NavLink>
                <NavLink href="/people">People</NavLink>
              </>
            ) : (
              <NavLink href="/queue" section={['/submissions/']}>
                My marking
              </NavLink>
            )}
          </nav>
          <div className="ml-auto flex items-center gap-x-3.5 text-sm sm:gap-x-5">
            <Link href="/account" className="inline-flex min-h-11 items-center">
              <span className="sm:hidden">Account</span>
              <span className="hidden sm:inline">
                {user.name}, {user.role}
              </span>
            </Link>
            <SignOutButton userId={user.id} />
          </div>
        </div>
      </TopBar>
      <main id="content" tabIndex={-1} className="flex flex-1 flex-col outline-none">
        {children}
      </main>
    </>
  );
}
