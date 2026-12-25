'use client';

import ErrorPage from './(app)/error';

/** The header asks the API too. When that fails there is no header to show an error under. */
export default function ErrorWithoutHeader(props: { error: unknown; retry: () => void }) {
  return (
    <main className="mx-auto max-w-xl px-4 py-16">
      <ErrorPage {...props} />
    </main>
  );
}
