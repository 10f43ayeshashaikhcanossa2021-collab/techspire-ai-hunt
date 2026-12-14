import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronDown,
  Loader2,
  LogOut,
  Menu,
  Settings,
  User as UserIcon,
} from 'lucide-react';
import { getInitials } from '../utils/formatters';

interface TopBarProps {
  pageTitle: string;
  displayName: string;
  email: string;
  profileLoading?: boolean;
  onMenuOpen: () => void;
  onLogout: () => Promise<void>;
  loggingOut: boolean;
}

export function TopBar({
  pageTitle,
  displayName,
  email,
  profileLoading = false,
  onMenuOpen,
  onLogout,
  loggingOut,
}: TopBarProps) {
  const navigate = useNavigate();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!dropdownOpen) {
      return;
    }

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDropdownOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [dropdownOpen]);

  const handleNavigate = (path: string) => {
    setDropdownOpen(false);
    navigate(path);
  };

  const handleSignOutClick = async () => {
    if (loggingOut) return;
    await onLogout();
    setDropdownOpen(false);
  };

  return (
    <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onMenuOpen}
          aria-label="Open navigation menu"
          className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2 text-sm min-w-0">
          <span className="text-slate-500 hidden sm:inline whitespace-nowrap">Workspace</span>
          <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
            /
          </span>
          <span className="font-display font-semibold text-slate-900 truncate">
            {pageTitle}
          </span>
        </div>
      </div>

      <div className="relative flex items-center shrink-0" ref={dropdownRef}>
        <button
          type="button"
          onClick={() => setDropdownOpen((prev) => !prev)}
          aria-expanded={dropdownOpen}
          aria-haspopup="menu"
          aria-label="Open user profile menu"
          className="flex items-center gap-2.5 rounded-full sm:rounded-lg border border-transparent hover:border-slate-200 hover:bg-slate-50 p-1 sm:px-2.5 sm:py-1.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
        >
          {profileLoading ? (
            <>
              <div className="w-8 h-8 rounded-full bg-slate-200 animate-pulse shrink-0" />
              <div className="hidden sm:block h-4 w-24 rounded bg-slate-200 animate-pulse" />
            </>
          ) : (
            <>
              <div className="w-8 h-8 rounded-full bg-slate-900 text-white text-xs font-semibold flex items-center justify-center shrink-0 ring-2 ring-slate-100">
                {getInitials(displayName)}
              </div>
              <span className="hidden sm:block text-sm font-medium text-slate-700 max-w-[160px] truncate">
                {displayName}
              </span>
            </>
          )}
          <ChevronDown
            className={`w-4 h-4 text-slate-400 transition-transform duration-150 shrink-0 ${
              dropdownOpen ? 'rotate-180 text-slate-600' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        {dropdownOpen && (
          <div
            role="menu"
            aria-label="User account menu"
            className="absolute right-0 top-full mt-2 w-64 max-w-[calc(100vw-2rem)] rounded-xl bg-white border border-slate-200 shadow-lg py-1.5 z-50"
          >
            <div className="px-4 py-3 border-b border-slate-100">
              {profileLoading ? (
                <div className="space-y-1.5">
                  <div className="h-4 w-28 rounded bg-slate-200 animate-pulse" />
                  <div className="h-3 w-40 rounded bg-slate-100 animate-pulse" />
                </div>
              ) : (
                <>
                  <p className="text-sm font-semibold text-slate-900 truncate">{displayName}</p>
                  <p className="text-xs text-slate-500 truncate mt-0.5">{email || 'No email on record'}</p>
                </>
              )}
            </div>

            <div className="py-1">
              <button
                type="button"
                role="menuitem"
                onClick={() => handleNavigate('/profile')}
                className="w-full flex items-center gap-2.5 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors text-left cursor-pointer"
              >
                <UserIcon className="w-4 h-4 text-slate-400 shrink-0" />
                <span>My Profile</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => handleNavigate('/settings')}
                className="w-full flex items-center gap-2.5 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors text-left cursor-pointer"
              >
                <Settings className="w-4 h-4 text-slate-400 shrink-0" />
                <span>Settings</span>
              </button>
            </div>

            <div className="pt-1 border-t border-slate-100">
              <button
                type="button"
                role="menuitem"
                onClick={handleSignOutClick}
                disabled={loggingOut}
                className="w-full flex items-center gap-2.5 px-4 py-2 text-sm text-red-600 hover:bg-red-50 transition-colors text-left cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {loggingOut ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <LogOut className="w-4 h-4 shrink-0" />
                )}
                <span>{loggingOut ? 'Signing out...' : 'Sign Out'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
