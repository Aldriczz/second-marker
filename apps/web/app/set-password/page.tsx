import type { Metadata } from 'next';
import { connection } from 'next/server';
import { AccountPage } from '@/components/account-page';
import { SetPasswordForm } from '@/components/set-password-form';

export const metadata: Metadata = { title: 'New password' };

export default async function SetPasswordPage() {
  // Made for each request, because the security policy has a new nonce each time.
  await connection();
  return (
    <AccountPage title="Your new password">
      <SetPasswordForm />
    </AccountPage>
  );
}
