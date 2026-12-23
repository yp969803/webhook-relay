'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS = [['/', 'Today'], ['/events', 'Events'], ['/setup', 'Setup'], ['/playground', 'Playground']];

export function Nav() {
  const path = usePathname();
  return (
    <nav aria-label="Main">
      {LINKS.map(([href, label]) => (
        <Link key={href} href={href} aria-current={(href === '/' ? path === '/' : path.startsWith(href)) ? 'page' : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
