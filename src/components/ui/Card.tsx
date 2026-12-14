import React from 'react';

type CardPadding = 'none' | 'sm' | 'md' | 'lg';

const PADDING_CLASSES: Record<CardPadding, string> = {
  none: '',
  sm: 'p-4',
  md: 'p-5 sm:p-6',
  lg: 'p-6 sm:p-8',
};

export interface CardProps extends React.HTMLAttributes<HTMLElement> {
  as?: 'div' | 'section' | 'article';
  padding?: CardPadding;
}

export function Card({
  as: Component = 'section',
  padding = 'md',
  className = '',
  children,
  ...props
}: CardProps) {
  return (
    <Component
      className={[
        'bg-white border border-slate-200 rounded-xl',
        PADDING_CLASSES[padding],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    >
      {children}
    </Component>
  );
}
