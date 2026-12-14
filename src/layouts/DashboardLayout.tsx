import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sidebar } from '../components/Sidebar';
import { TopBar } from '../components/TopBar';
import { useAuth } from '../hooks/useAuth';
import { logoutUser } from '../services/authService';

interface DashboardLayoutProps {
  pageTitle: string;
  children: React.ReactNode;
}

export function DashboardLayout({ pageTitle, children }: DashboardLayoutProps) {
  const { user, displayName, profileLoading } = useAuth();
  const navigate = useNavigate();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    if (!sidebarOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSidebarOpen(false);
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [sidebarOpen]);

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await logoutUser();
      navigate('/login', { replace: true });
    } catch (error) {
      console.error('Error signing out:', error);
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex overflow-x-hidden">
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onLogout={handleLogout}
        loggingOut={loggingOut}
        displayName={displayName}
        email={user?.email || ''}
        profileLoading={profileLoading}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar
          pageTitle={pageTitle}
          displayName={displayName}
          email={user?.email || ''}
          profileLoading={profileLoading}
          onMenuOpen={() => setSidebarOpen(true)}
          onLogout={handleLogout}
          loggingOut={loggingOut}
        />

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-8 min-w-0">
          <div className="max-w-[1280px] mx-auto">{children}</div>
        </main>
      </div>
    </div>
  );
}
