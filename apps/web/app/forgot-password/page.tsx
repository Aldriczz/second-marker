import type { Metadata } from 'next';
import { connection } from 'next/server';
import { AccountPage } from '@/components/account-page';
import { ForgotPasswordForm } from '@/components/forgot-password-form';

export const metadata: Metadata = { title: 'Forgotten password' };

export default async function ForgotPasswordPage() {
  await connection();
  return (
    <AccountPage title="Choose a new password">
      <p className="text-soft">Give the address of your account. The mail has a link to choose a new password.</p>
      <ForgotPasswordForm isDemo={process.env.DEMO === 'true'} />
    </AccountPage>
  );
}
