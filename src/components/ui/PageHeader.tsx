import React from 'react';

interface PageHeaderProps {
  title: string;
  description?: string;
  kicker?: string;
  actions?: React.ReactNode;
}

export function PageHeader({ title, description, kicker, actions }: PageHeaderProps) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="min-w-0">
        {kicker && (
          <p className="text-[13px] font-medium text-indigo-600 mb-1">{kicker}</p>
        )}
        <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight [text-wrap:balance]">
          {title}
        </h1>
        {description && (
          <p className="text-sm text-slate-600 mt-1 leading-relaxed">{description}</p>
        )}
      </div>

      {actions && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>}
    </div>
  );
}
