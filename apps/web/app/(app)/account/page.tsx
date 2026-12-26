import type { Metadata } from 'next';
import { ChangePasswordForm } from '@/components/change-password-form';
import { api, read } from '@/lib/api';

export const metadata: Metadata = { title: 'Your account' };

export default async function OwnAccountPage() {
  const user = await read(api.GET('/api/auth/me'));
  return (
    <div className="grid max-w-5xl items-start gap-x-16 gap-y-8 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div>
        <h1 className="text-2xl font-bold break-words">{user.name}</h1>
        <dl className="mt-6 divide-y divide-rule border-y border-edge">
          {[
            ['Email', user.email],
            ['Role', user.role === 'coordinator' ? 'Coordinator, makes assignments and decides' : 'Marker, gives marks'],
          ].map(([label, value]) => (
            <div key={label} className="grid grid-cols-[4rem_minmax(0,1fr)] gap-x-4 py-3">
              <dt className="text-soft">{label}</dt>
              <dd className="break-words">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <section aria-labelledby="password">
        <h2 id="password" className="mb-3 text-lg font-bold md:mt-2">
          Change your password
        </h2>
        <ChangePasswordForm />
      </section>
    </div>
  );
}
