import React from 'react';

interface EmptyStateProps {
  icon: React.ReactNode;
  accentIcon?: React.ReactNode;
  title: string;
  description: string;
  meta?: React.ReactNode;
  action?: React.ReactNode;
  compact?: boolean;
}

export function EmptyState({
  icon,
  accentIcon,
  title,
  description,
  meta,
  action,
  compact = false,
}: EmptyStateProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center text-center px-4 ${
        compact ? 'py-8' : 'py-10 sm:py-12'
      }`}
    >
      <div className="relative mb-4">
        <div className="w-14 h-14 rounded-2xl bg-slate-50 border border-dashed border-slate-300 flex items-center justify-center">
          <div className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-600">
            {icon}
          </div>
        </div>
        {accentIcon && (
          <div
            className="absolute -top-1.5 -right-1.5 w-6 h-6 rounded-full bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600"
            aria-hidden="true"
          >
            {accentIcon}
          </div>
        )}
      </div>

      <h3 className="text-base font-semibold text-slate-900">{title}</h3>
      <p className="text-[13px] sm:text-sm text-slate-600 max-w-md mt-1.5 leading-relaxed">
        {description}
      </p>

      {meta && <div className="mt-5">{meta}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
