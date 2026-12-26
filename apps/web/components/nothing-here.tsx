import Link from 'next/link';
import { Notice } from './notice';

export function NothingHere() {
  return (
    <Notice
      title="Nothing here for this account"
      action={
        <Link href="/" className="button">
          Go to my start page
        </Link>
      }
    >
      <p>
        The page does not exist, or it belongs to someone else. If you have two accounts, check
        which one is signed in.
      </p>
    </Notice>
  );
}
