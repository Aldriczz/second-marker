'use client';

import { useEffect } from 'react';
import { allowCopies, keepOnlyCopiesOf, removeAllCopies } from '@/lib/marking/copies';
import { onOtherTab, SAVE_NOW, tellOtherTabs } from '@/lib/marking/tabs';

/** Keeps the tabs of one browser with one person, and removes what somebody else left behind. */
export function SessionGuard({ userId }: { userId: string }) {
  useEffect(() => {
    allowCopies();
    keepOnlyCopiesOf(userId);
    tellOtherTabs({ type: 'session', userId });
    return onOtherTab((message) => {
      if (message.type !== 'session') return;
      if (message.userId === userId) {
        // Signed in again after the session had ended, so waiting work can be sent.
        window.dispatchEvent(new Event(SAVE_NOW));
      } else {
        removeAllCopies();
        window.location.reload();
      }
    });
  }, [userId]);
  return null;
}
