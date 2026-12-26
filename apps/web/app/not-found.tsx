import { connection } from 'next/server';
import { NothingHere } from '@/components/nothing-here';
import { TopBar } from '@/components/top-bar';

export default async function NotFound() {
  // Not built in advance: the security policy only runs scripts with the number of this request.
  await connection();
  return (
    <>
      <TopBar>
        <p className="py-2.5 text-lg font-bold">Second Marker</p>
      </TopBar>
      <main className="mx-auto max-w-[86rem] px-4 py-8 lg:px-8">
        <NothingHere />
      </main>
    </>
  );
}
