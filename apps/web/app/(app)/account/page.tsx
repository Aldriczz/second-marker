import type { Metadata } from 'next';
import { ChangePasswordForm } from '@/components/change-password-form';
import { Stage } from '@/components/stage';
import { api, read } from '@/lib/api';

export const metadata: Metadata = { title: 'Your account' };

export default async function OwnAccountPage() {
  const user = await read(api.GET('/api/auth/me'));
  return (
    <>
      <Stage>
        <h1 className="loud-long break-words">{user.name}</h1>
        <p className="mt-4 text-lg break-words">{user.email}</p>
        <p className="mt-1 text-lg">
          {user.role === 'coordinator' ? 'Coordinator, makes assignments and decides' : 'Marker, gives marks'}
        </p>
      </Stage>
      <section aria-labelledby="password" className="page py-10">
        <div className="max-w-lg">
          <h2 id="password" className="mb-5 text-2xl font-extrabold">
            Change your password
          </h2>
          <ChangePasswordForm />
        </div>
      </section>
    </>
  );
}
