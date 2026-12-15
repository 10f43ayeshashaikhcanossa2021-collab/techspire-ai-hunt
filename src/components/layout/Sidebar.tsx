'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  Award,
  BookmarkCheck,
  Briefcase,
  CalendarClock,
  FileText,
  FolderKanban,
  Globe,
  Kanban,
  LayoutDashboard,
  ListChecks,
  LogOut,
  PlusCircle,
  Search,
  Settings,
  Sparkles,
  Star,
  User,
  X,
} from 'lucide-react';
import { Logo } from '@/components/Logo';
import { useAuth } from '@/hooks/useAuth';

interface SidebarProps {
  open: boolean;
  onClose: () => void;
}

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface NavGroup {
  heading: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    heading: 'Overview',
    items: [{ label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard }],
  },
  {
    heading: 'Campaigns',
    items: [
      { label: 'New Campaign', href: '/campaigns/new', icon: PlusCircle },
      { label: 'Campaign List', href: '/campaigns', icon: FolderKanban },
      { label: 'Campaign Monitor', href: '/campaigns/monitor', icon: Activity },
    ],
  },
  {
    heading: 'Discovery & Leads',
    items: [
      { label: 'Find Leads', href: '/find-leads', icon: Search },
      { label: 'Saved Leads', href: '/leads', icon: BookmarkCheck },
      { label: 'All Leads', href: '/leads/all', icon: ListChecks },
    ],
  },
  {
    heading: 'Research & Pitches',
    items: [
      { label: 'Website Research', href: '/website-audit', icon: Globe },
      { label: 'AI Research', href: '/ai-research', icon: Sparkles },
      { label: 'Lead Scoring', href: '/lead-scoring', icon: Award },
      { label: 'Sales Pitches', href: '/sales-pitches', icon: FileText },
    ],
  },
  {
    heading: 'CRM & Deals',
    items: [
      { label: 'CRM Pipeline', href: '/crm', icon: Kanban },
      { label: 'Interested Leads', href: '/interested-leads', icon: Star },
      { label: 'Follow-ups', href: '/followups', icon: CalendarClock },
      { label: 'Deals & Proposals', href: '/deals', icon: Briefcase },
    ],
  },
  {
    heading: 'Workspace',
    items: [
      { label: 'Settings', href: '/settings', icon: Settings },
      { label: 'Profile', href: '/profile', icon: User },
    ],
  },
];

export function Sidebar({ open, onClose }: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, profile, organisation, signOut } = useAuth();

  const handleSignOut = async () => {
    await signOut();
    router.push('/login');
  };

  const isActive = (href: string) => {
    if (href === '/campaigns') {
      return (
        pathname === '/campaigns' ||
        (pathname.startsWith('/campaigns/') &&
          pathname !== '/campaigns/new' &&
          pathname !== '/campaigns/monitor')
      );
    }
    if (href === '/leads') {
      return (
        pathname === '/leads' ||
        (pathname.startsWith('/leads/') && pathname !== '/leads/all')
      );
    }
    return pathname === href;
  };

  return (
    <>
      {open && (
        <div
          aria-hidden="true"
          onClick={onClose}
          className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-xs lg:hidden"
        />
      )}

      <aside
        aria-label="Workspace Navigation"
        className={`fixed inset-y-0 left-0 z-50 w-[260px] bg-[#0B1120] text-slate-200 flex flex-col border-r border-slate-800/80 transition-transform duration-200 ease-out lg:sticky lg:top-0 lg:h-dvh lg:translate-x-0 lg:visible shrink-0 ${
          open ? 'translate-x-0 visible' : '-translate-x-full invisible lg:visible'
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-slate-800/80 shrink-0">
          <Link href="/dashboard" onClick={onClose} className="min-w-0">
            <Logo variant="light" />
          </Link>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="lg:hidden rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {NAV_GROUPS.map((group) => (
            <div key={group.heading}>
              <p className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {group.heading}
              </p>
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = isActive(item.href);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={onClose}
                        className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                          active
                            ? 'bg-indigo-600 text-white shadow-xs'
                            : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-slate-800/80 bg-[#080D19] shrink-0">
          <div className="px-2 py-1.5 mb-2">
            <p className="text-xs font-semibold text-white truncate">
              {profile?.display_name || user?.email || 'Guest Preview'}
            </p>
            <p className="text-[11px] text-slate-400 truncate">
              {organisation?.name || (user ? 'Workspace Active' : 'Setup Required')}
            </p>
          </div>
          {user && (
            <button
              type="button"
              onClick={handleSignOut}
              className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span>Sign out</span>
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
