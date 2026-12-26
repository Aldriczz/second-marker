'use client';

import { useEffect } from 'react';
import { Notice } from '@/components/notice';

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <Notice
      title="This page could not be loaded"
      isProblem
      action={
        <button type="button" className="button" onClick={() => retry()}>
          Try again
        </button>
      }
    >
      <p>
        The marks are safe: only reading them failed. Try again in a minute. If it keeps failing, tell
        the person who looks after Second Marker.
      </p>
    </Notice>
  );
}
