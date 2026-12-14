import { Link } from 'react-router-dom';
import { ArrowLeft, Layers } from 'lucide-react';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { NavItem } from '../types/navigation';

interface PlaceholderModulePageProps {
  moduleItem: NavItem;
}

export function PlaceholderModulePage({ moduleItem }: PlaceholderModulePageProps) {
  return (
    <DashboardLayout pageTitle={moduleItem.label}>
      <div className="max-w-2xl bg-white border border-slate-200 rounded-xl p-8">
        <div className="w-11 h-11 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 mb-5">
          <Layers className="w-5 h-5" />
        </div>

        <p className="text-xs font-medium text-indigo-600 mb-2">
          {moduleItem.phase} Roadmap · Planned Workspace Module
        </p>
        <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
          {moduleItem.label}
        </h1>
        <p className="text-sm sm:text-base text-slate-600 mt-3 leading-relaxed">
          {moduleItem.description}
        </p>

        <div className="mt-6 pt-6 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <p className="text-xs text-slate-500">
            Phase 1 includes authentication, protected workspace routing, the main dashboard, and account settings.
          </p>
          <Link
            to="/dashboard"
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Return to Dashboard
          </Link>
        </div>
      </div>
    </DashboardLayout>
  );
}
