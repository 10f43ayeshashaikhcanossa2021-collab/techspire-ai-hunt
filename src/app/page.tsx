'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';

export default function HomePage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [showFallback, setShowFallback] = useState(false);

  useEffect(() => {
    if (loading) return;
    const target = user ? '/dashboard' : '/login';
    router.replace(target);

    const timer = window.setTimeout(() => {
      setShowFallback(true);
    }, 1500);

    return () => window.clearTimeout(timer);
  }, [loading, user, router]);

  return (
    <div className="min-h-dvh flex flex-col items-center justify-center gap-3 bg-slate-50 px-4">
      <div className="text-sm text-slate-500">Loading TechSpire workspace...</div>
      {showFallback && (
        <Link
          href={user ? '/dashboard' : '/login'}
          className="text-xs font-medium text-indigo-600 hover:underline"
        >
          Click here to continue &rarr;
        </Link>
      )}
    </div>
  );
}
