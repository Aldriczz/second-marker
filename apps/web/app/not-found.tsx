import Link from 'next/link';
import { connection } from 'next/server';

export default async function NotFound() {
  // Not built in advance: the security policy only runs scripts with the number of this request.
  await connection();
  return (
    <main className="mx-auto max-w-xl px-4 py-16">
      <div className="sheet p-6">
        <h1 className="text-xl font-bold">Nothing here for this account</h1>
        <p className="mt-2 text-soft">
          The page does not exist, or it belongs to someone else. If you have two accounts, check
          which one is signed in.
        </p>
        <Link href="/" className="button mt-4">
          Go to my start page
        </Link>
      </div>
    </main>
  );
}
