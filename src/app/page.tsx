import { redirect } from 'next/navigation';
import { getServerAuthContext } from '@/lib/supabase/server';

export default async function HomePage() {
  const auth = await getServerAuthContext();
  if (auth.ok) {
    redirect('/dashboard');
  }
  redirect('/login');
}
