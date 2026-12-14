import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';

interface StatCardProps {
  label: string;
  value: number;
  helperText: string;
  icon: React.ReactNode;
  to?: string;
  loading?: boolean;
}

export function StatCard({
  label,
  value,
  helperText,
  icon,
  to,
  loading = false,
}: StatCardProps) {
  const cardContent = (
    <>
      <div className="flex items-center justify-between gap-3 mb-4">
        <span className="text-sm font-medium text-slate-600 group-hover:text-slate-900 transition-colors">
          {label}
        </span>
        <div className="w-9 h-9 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center text-slate-700 group-hover:bg-indigo-50 group-hover:border-indigo-200 group-hover:text-indigo-600 transition-colors shrink-0">
          {icon}
        </div>
      </div>

      {loading ? (
        <div
          className="h-9 w-20 rounded-md bg-slate-200/80 animate-pulse mb-2"
          aria-label={`Loading ${label}`}
        />
      ) : (
        <div className="font-mono text-3xl font-semibold tracking-tight text-slate-900 tabular-nums mb-2">
          {value.toLocaleString('en-US')}
        </div>
      )}

      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-slate-500">{helperText}</p>
        {to && (
          <ArrowUpRight
            className="w-3.5 h-3.5 text-slate-300 group-hover:text-indigo-600 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all shrink-0"
            aria-hidden="true"
          />
        )}
      </div>
    </>
  );

  if (to) {
    return (
      <Link
        to={to}
        aria-label={`${label}: ${loading ? 'Loading' : value.toLocaleString('en-US')}. View in CRM`}
        className="group block bg-white border border-slate-200 rounded-xl p-6 transition-all duration-150 hover:border-indigo-300 hover:shadow-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2"
      >
        {cardContent}
      </Link>
    );
  }

  return (
    <div className="group bg-white border border-slate-200 rounded-xl p-6 transition-colors hover:border-slate-300">
      {cardContent}
    </div>
  );
}
