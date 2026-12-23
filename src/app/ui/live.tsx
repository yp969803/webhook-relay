'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** Keep the page current while someone watches it, without disturbing a selection. */
export function Live({ seconds = 3 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => {
      const busy = document.hidden || document.querySelector('input[type=checkbox]:checked');
      if (!busy) router.refresh();
    }, seconds * 1000);
    return () => clearInterval(timer);
  }, [router, seconds]);
  return null;
}
