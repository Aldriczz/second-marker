'use client';

import { TopBar } from '@/components/top-bar';
import ErrorPage from './(app)/error';

/** The header asks the API too. When that fails, this shows one without links. */
export default function ErrorWithoutHeader(props: { error: unknown; retry: () => void }) {
  return (
    <>
      <TopBar>
        <p className="py-2.5 text-lg font-extrabold tracking-tight">Second Marker</p>
      </TopBar>
      <main className="flex flex-1 flex-col">
        <ErrorPage {...props} />
      </main>
    </>
  );
}
