'use client';

import Link from 'next/link';
import { Menu, PlusCircle, Search } from 'lucide-react';
import { Logo } from '@/components/Logo';
import { Button } from '@/components/ui/button';

interface TopBarProps {
  onMenuOpen: () => void;
}

export function TopBar({ onMenuOpen }: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onMenuOpen}
          aria-label="Open navigation menu"
          className="lg:hidden inline-flex items-center justify-center w-10 h-10 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900"
        >
          <Menu className="w-5 h-5" />
        </button>
        <div className="lg:hidden min-w-0">
          <Logo variant="dark" compact />
        </div>
        <span className="hidden sm:inline-block text-xs font-medium text-slate-500">
          B2B Lead Discovery &amp; Sales Intelligence
        </span>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        <Link href="/find-leads">
          <Button variant="outline" size="sm">
            <Search className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Find Leads</span>
          </Button>
        </Link>
        <Link href="/campaigns/new">
          <Button size="sm">
            <PlusCircle className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">New Campaign</span>
          </Button>
        </Link>
      </div>
    </header>
  );
}
