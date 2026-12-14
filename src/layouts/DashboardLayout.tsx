import React, { useEffect, useRef, useState } from 'react';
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
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!sidebarOpen) {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const mediaQuery = window.matchMedia('(min-width: 1024px)');
    const handleViewportChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        setSidebarOpen(false);
      }
    };
    mediaQuery.addEventListener('change', handleViewportChange);

    return () => {
      document.body.style.overflow = previousOverflow;
      mediaQuery.removeEventListener('change', handleViewportChange);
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
    <div className="min-h-screen bg-slate-50 flex overflow-x-clip">
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        returnFocusRef={menuButtonRef}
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
          menuButtonRef={menuButtonRef}
          onLogout={handleLogout}
          loggingOut={loggingOut}
        />

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 sm:py-8 min-w-0">
          <div className="max-w-[1280px] mx-auto">{children}</div>
        </main>
      </div>
    </div>
  );
}
