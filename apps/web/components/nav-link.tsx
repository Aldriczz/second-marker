'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

interface NavLinkProps {
  href: string;
  children: string;
  /** The background that the link stands on. */
  tone?: 'dark' | 'light';
  /** Other addresses that belong to this link. It stays marked on them. */
  section?: string[];
}

export function NavLink({ href, children, tone = 'dark', section = [] }: NavLinkProps) {
  const path = usePathname();
  const current = path === href ? 'page' : section.some((start) => path.startsWith(start)) ? 'true' : undefined;
  const colours =
    tone === 'dark'
      ? 'hover:border-edge focus-visible:outline-sheet aria-[current]:border-sheet aria-[current]:font-semibold'
      : 'hover:border-edge aria-[current]:border-ink aria-[current]:font-semibold';
  return (
    <Link
      href={href}
      aria-current={current}
      className={`inline-flex min-h-11 items-center border-b-4 border-transparent pt-1 no-underline ${colours}`}
    >
      {children}
    </Link>
  );
}
