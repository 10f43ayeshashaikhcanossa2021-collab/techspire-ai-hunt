interface LogoProps {
  variant?: 'light' | 'dark';
  compact?: boolean;
}

export function Logo({ variant = 'dark', compact = false }: LogoProps) {
  const titleColor = variant === 'light' ? 'text-white' : 'text-slate-900';

  return (
    <div className="inline-flex items-center gap-3 select-none shrink-0">
      <div className="w-9 h-9 rounded-lg bg-indigo-600 flex items-center justify-center shrink-0">
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="text-white"
        >
          <path
            d="M12 2L19 7V17L12 22L5 17V7L12 2Z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <path
            d="M12 7V17M7.5 9.5L16.5 14.5M16.5 9.5L7.5 14.5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      </div>
      {!compact && (
        <span className={`font-display text-base font-bold tracking-tight whitespace-nowrap ${titleColor}`}>
          TechSpire AI Sales Hunter
        </span>
      )}
    </div>
  );
}
