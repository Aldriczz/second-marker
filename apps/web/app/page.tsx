import { redirect } from 'next/navigation';
import { api, read } from '@/lib/api';

export default async function Home() {
  const user = await read(api.GET('/api/auth/me'));
  redirect(user.role === 'coordinator' ? '/assignments' : '/queue');
}
