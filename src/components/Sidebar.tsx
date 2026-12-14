import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  BarChart3,
  Briefcase,
  FileText,
  LayoutDashboard,
  Loader2,
  LogOut,
  Megaphone,
  Search,
  Settings,
  Sparkles,
  X,
} from 'lucide-react';
import { Logo } from './Logo';
import { NavRouteId, SIDEBAR_NAV_ITEMS } from '../types/navigation';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  onLogout: () => void;
  loggingOut: boolean;
  displayName: string;
  email: string;
  profileLoading?: boolean;
}

const NAV_ICONS: Record<NavRouteId, React.ReactNode> = {
  dashboard: <LayoutDashboard className="w-4 h-4 shrink-0" />,
  'find-leads': <Search className="w-4 h-4 shrink-0" />,
  campaigns: <Megaphone className="w-4 h-4 shrink-0" />,
  'ai-research': <Sparkles className="w-4 h-4 shrink-0" />,
  'sales-pitches': <FileText className="w-4 h-4 shrink-0" />,
  crm: <Briefcase className="w-4 h-4 shrink-0" />,
  analytics: <BarChart3 className="w-4 h-4 shrink-0" />,
  settings: <Settings className="w-4 h-4 shrink-0" />,
};

export function Sidebar({
  isOpen,
  onClose,
  onLogout,
  loggingOut,
  displayName,
  email,
  profileLoading = false,
}: SidebarProps) {
  return (
    <>
      {/* Mobile backdrop */}
      <div
        className={`fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-[1px] transition-opacity duration-200 lg:hidden ${
          isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        aria-label="Primary navigation"
        className={`fixed inset-y-0 left-0 z-50 w-[260px] bg-[#0B1120] text-slate-200 border-r border-slate-800/80 flex flex-col transition-transform duration-200 ease-out lg:static lg:translate-x-0 shrink-0 ${
          isOpen ? 'translate-x-0 shadow-2xl lg:shadow-none' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800/80 shrink-0">
          <Logo variant="light" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-5 space-y-1">
          {SIDEBAR_NAV_ITEMS.map((item) => (
            <NavLink
              key={item.id}
              to={item.path}
              onClick={onClose}
              className={({ isActive }) =>
                `group relative flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-all duration-150 ease-out whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                  isActive
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <span
                      className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-5 rounded-r-full bg-indigo-200"
                      aria-hidden="true"
                    />
                  )}
                  <span className="flex items-center gap-3 min-w-0">
                    <span
                      className={`transition-colors duration-150 ${
                        isActive ? 'text-white' : 'text-slate-400 group-hover:text-slate-200'
                      }`}
                    >
                      {NAV_ICONS[item.id]}
                    </span>
                    <span className="truncate">{item.label}</span>
                  </span>
                  {isActive && (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-indigo-200 shrink-0"
                      aria-hidden="true"
                    />
                  )}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="p-4 border-t border-slate-800/80 shrink-0">
          <div className="mb-3 px-1">
            {profileLoading ? (
              <div className="space-y-1.5" aria-label="Loading user details">
                <div className="h-4 w-28 rounded bg-slate-800 animate-pulse" />
                <div className="h-3 w-40 rounded bg-slate-800/80 animate-pulse" />
              </div>
            ) : (
              <>
                <p className="text-sm font-medium text-white truncate">{displayName}</p>
                <p className="text-xs text-slate-400 truncate mt-0.5">{email}</p>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={onLogout}
            disabled={loggingOut}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-900/70 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {loggingOut ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <LogOut className="w-3.5 h-3.5" />
            )}
            <span>{loggingOut ? 'Signing out...' : 'Sign out'}</span>
          </button>
        </div>
      </aside>
    </>
  );
}
