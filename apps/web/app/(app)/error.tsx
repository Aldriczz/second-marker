'use client';

import { useEffect } from 'react';

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <div className="sheet max-w-xl p-6">
      <h1 className="text-xl font-bold">This page could not be loaded</h1>
      <p className="mt-2 text-soft">
        The marks are safe: only reading them failed. Try again in a minute. If it keeps failing, tell
        the person who looks after Second Marker.
      </p>
      <button type="button" className="button mt-4" onClick={() => retry()}>
        Try again
      </button>
    </div>
  );
}
