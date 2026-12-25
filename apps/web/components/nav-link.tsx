'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

interface NavLinkProps {
  href: string;
  children: string;
  /** The background that the link stands on. */
  tone?: 'dark' | 'light';
}

export function NavLink({ href, children, tone = 'dark' }: NavLinkProps) {
  const isCurrent = usePathname() === href;
  const colours =
    tone === 'dark'
      ? 'focus-visible:outline-sheet aria-[current=page]:border-sheet'
      : 'aria-[current=page]:border-ink aria-[current=page]:font-semibold';
  return (
    <Link
      href={href}
      aria-current={isCurrent ? 'page' : undefined}
      className={`inline-flex min-h-11 items-center border-b-4 border-transparent pt-1 no-underline hover:border-edge ${colours}`}
    >
      {children}
    </Link>
  );
}
