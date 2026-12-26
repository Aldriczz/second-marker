'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

interface NavLinkProps {
  href: string;
  children: string;
  /** Other addresses that belong to this link. It stays marked on them. */
  section?: string[];
}

export function NavLink({ href, children, section = [] }: NavLinkProps) {
  const path = usePathname();
  const current = path === href ? 'page' : section.some((start) => path.startsWith(start)) ? 'true' : undefined;
  return (
    <Link
      href={href}
      aria-current={current}
      className="inline-flex min-h-12 items-center border-b-4 border-transparent pt-1 whitespace-nowrap no-underline hover:border-edge aria-[current]:border-sheet aria-[current]:font-bold"
    >
      {children}
    </Link>
  );
}
