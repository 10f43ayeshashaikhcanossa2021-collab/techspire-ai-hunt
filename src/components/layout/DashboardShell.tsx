'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Sidebar } from '@/components/layout/Sidebar';
import { TopBar } from '@/components/layout/TopBar';
import { SupabaseNotice } from '@/components/ui/supabase-notice';
import { useAuth } from '@/hooks/useAuth';

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { user, loading, supabaseConfigured } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && supabaseConfigured && !user) {
      router.replace('/login');
    }
  }, [loading, supabaseConfigured, user, router]);

  return (
    <div className="min-h-dvh flex bg-slate-50">
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar onMenuOpen={() => setSidebarOpen(true)} />
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-7xl w-full mx-auto space-y-6">
          {!supabaseConfigured && <SupabaseNotice />}
          {children}
        </main>
      </div>
    </div>
  );
}
