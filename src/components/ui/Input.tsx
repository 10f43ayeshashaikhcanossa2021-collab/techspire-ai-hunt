import React from 'react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  id: string;
  label: string;
  labelRight?: React.ReactNode;
  helperText?: string;
  error?: string | null;
  rightAdornment?: React.ReactNode;
}

export function Input({
  id,
  label,
  labelRight,
  helperText,
  error,
  rightAdornment,
  className = '',
  ...props
}: InputProps) {
  const describedById = error ? `${id}-error` : helperText ? `${id}-helper` : undefined;

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <label htmlFor={id} className="block text-sm font-medium text-slate-700">
          {label}
        </label>
        {labelRight}
      </div>

      <div className="relative">
        <input
          id={id}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={describedById}
          className={[
            'w-full min-h-[44px] rounded-lg border bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-500 transition-colors',
            'focus:outline-none focus:ring-2',
            error
              ? 'border-red-300 focus:border-red-600 focus:ring-red-600/20'
              : 'border-slate-300 focus:border-indigo-600 focus:ring-indigo-600/20',
            'disabled:bg-slate-50 disabled:text-slate-600 disabled:cursor-not-allowed',
            rightAdornment ? 'pr-12' : '',
            className,
          ]
            .filter(Boolean)
            .join(' ')}
          {...props}
        />
        {rightAdornment && (
          <div className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center">
            {rightAdornment}
          </div>
        )}
      </div>

      {error ? (
        <p id={`${id}-error`} className="mt-1.5 text-[13px] text-red-700">
          {error}
        </p>
      ) : helperText ? (
        <p id={`${id}-helper`} className="mt-1.5 text-[13px] text-slate-600">
          {helperText}
        </p>
      ) : null}
    </div>
  );
}
