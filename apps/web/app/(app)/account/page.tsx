import type { Metadata } from 'next';
import { ChangePasswordForm } from '@/components/change-password-form';
import { api, read } from '@/lib/api';

export const metadata: Metadata = { title: 'Your account' };

export default async function OwnAccountPage() {
  const user = await read(api.GET('/api/auth/me'));
  return (
    <>
      <h1 className="text-xl font-bold">{user.name}</h1>
      <p className="mt-1 text-soft">
        {user.email}, {user.role}
      </p>
      <h2 className="mt-6 mb-2 text-lg font-bold">Change your password</h2>
      <ChangePasswordForm />
    </>
  );
}
