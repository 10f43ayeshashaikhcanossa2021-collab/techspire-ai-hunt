import React, { RefObject, useRef } from 'react';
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
import { useDialogFocus } from '../hooks/useDialogFocus';
import { NavRouteId, SIDEBAR_NAV_ITEMS } from '../types/navigation';
import { Logo } from './Logo';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  returnFocusRef: RefObject<HTMLButtonElement | null>;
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
  returnFocusRef,
  onLogout,
  loggingOut,
  displayName,
  email,
  profileLoading = false,
}: SidebarProps) {
  const drawerRef = useRef<HTMLElement>(null);

  useDialogFocus(isOpen, drawerRef, onClose, returnFocusRef);

  return (
    <>
      {/* Mobile backdrop */}
      <div
        className={`fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-[1px] transition-opacity duration-200 lg:hidden ${
          isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none invisible'
        }`}
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        ref={drawerRef}
        tabIndex={-1}
        role={isOpen ? 'dialog' : undefined}
        aria-modal={isOpen ? true : undefined}
        aria-label="Primary navigation"
        className={`fixed inset-y-0 left-0 z-50 w-[260px] max-w-[85vw] h-dvh bg-[#0B1120] text-slate-200 border-r border-slate-800/80 flex flex-col transition-[transform,visibility] duration-200 ease-out lg:sticky lg:top-0 lg:h-dvh lg:w-[260px] lg:max-w-none lg:translate-x-0 lg:visible lg:pointer-events-auto shrink-0 focus:outline-none ${
          isOpen
            ? 'translate-x-0 visible pointer-events-auto shadow-2xl lg:shadow-none'
            : '-translate-x-full invisible pointer-events-none'
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between gap-2 border-b border-slate-800/80 shrink-0 min-w-0">
          <div className="min-w-0 flex-1">
            <Logo variant="light" />
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="lg:hidden min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1120]"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <nav aria-label="Workspace modules" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {SIDEBAR_NAV_ITEMS.map((item) => (
            <NavLink
              key={item.id}
              to={item.path}
              onClick={() => {
                if (isOpen) {
                  onClose();
                }
              }}
              className={({ isActive }) =>
                `group flex items-center justify-between gap-2.5 min-h-[44px] px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1120] ${
                  isActive
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <span className="flex items-center gap-3 min-w-0">
                    <span
                      className={`transition-colors duration-150 ${
                        isActive ? 'text-white' : 'text-slate-300 group-hover:text-white'
                      }`}
                    >
                      {NAV_ICONS[item.id]}
                    </span>
                    <span className="truncate">{item.label}</span>
                  </span>

                  {item.comingSoon && (
                    <span
                      className={`text-[11px] font-medium px-1.5 py-0.5 rounded shrink-0 ${
                        isActive
                          ? 'bg-indigo-500 text-white'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      Soon
                    </span>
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
                <p className="text-[13px] text-slate-300 truncate mt-0.5">{email}</p>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={onLogout}
            disabled={loggingOut}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-900/70 px-3.5 py-2 text-[13px] font-medium text-slate-200 hover:bg-slate-800 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1120]"
          >
            {loggingOut ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
            ) : (
              <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>{loggingOut ? 'Signing out...' : 'Sign out'}</span>
          </button>
        </div>
      </aside>
    </>
  );
}
