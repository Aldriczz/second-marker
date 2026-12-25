'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { LiveEvent } from '@contract';

// Many events together, such as those of an import, become one new read of the page.
const REFRESH_EVERY = 1000;
const FIRST_RETRY = 1000;
const LAST_RETRY = 30_000;

/**
 * Reads the page again when the server says that something on it has changed. The event only names
 * the thing. What this person may see is decided by the normal routes, as always.
 */
export function LiveRefresh() {
  const router = useRouter();
  const pathname = usePathname();
  const path = useRef(pathname);
  const [isLost, setIsLost] = useState(false);

  useEffect(() => {
    path.current = pathname;
  }, [pathname]);

  useEffect(() => {
    let source: EventSource | null = null;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let retry = FIRST_RETRY;

    function refreshSoon() {
      refreshTimer ??= setTimeout(() => {
        refreshTimer = undefined;
        router.refresh();
      }, REFRESH_EVERY);
    }

    function isOnThisPage(event: LiveEvent): boolean {
      if (event.type !== 'assignment') return true;
      // A page of one submission does not name its assignment, so it is read again to be sure.
      return !path.current.startsWith('/assignments/') || path.current.includes(event.id);
    }

    function open() {
      source = new EventSource('/api/events');
      source.onopen = () => {
        retry = FIRST_RETRY;
        setIsLost(false);
      };
      source.onmessage = (message: MessageEvent<string>) => {
        if (isOnThisPage(JSON.parse(message.data) as LiveEvent)) refreshSoon();
      };
      source.onerror = () => {
        setIsLost(true);
        // The browser tries again by itself after a cut, but not after an answer such as 502.
        if (source?.readyState !== EventSource.CLOSED) return;
        retryTimer = setTimeout(open, retry);
        retry = Math.min(retry * 2, LAST_RETRY);
      };
    }

    function close() {
      clearTimeout(retryTimer);
      source?.close();
      source = null;
    }

    // A browser allows six connections to one address, and hidden tabs would use them up. The first
    // event after opening is always "refresh", so a tab that comes back is up to date again.
    function followVisibility() {
      if (document.hidden) close();
      else if (!source) open();
    }

    followVisibility();
    document.addEventListener('visibilitychange', followVisibility);
    return () => {
      document.removeEventListener('visibilitychange', followVisibility);
      clearTimeout(refreshTimer);
      close();
    };
  }, [router]);

  return (
    <p role="status" className="text-sm">
      {isLost && 'Not live. Connecting again'}
    </p>
  );
}
