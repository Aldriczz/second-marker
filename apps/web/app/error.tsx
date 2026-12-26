'use client';

import { TopBar } from '@/components/top-bar';
import ErrorPage from './(app)/error';

/** The header asks the API too. When that fails, this shows one without links. */
export default function ErrorWithoutHeader(props: { error: unknown; retry: () => void }) {
  return (
    <>
      <TopBar>
        <p className="py-2.5 text-lg font-bold">Second Marker</p>
      </TopBar>
      <main className="mx-auto max-w-[86rem] px-4 py-8 lg:px-8">
        <ErrorPage {...props} />
      </main>
    </>
  );
}
