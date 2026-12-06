import React from 'react';

export type BadgeTone = 'neutral' | 'primary' | 'cyan' | 'success' | 'warning' | 'danger';

interface BadgeProps {
  tone?: BadgeTone;
  dot?: boolean;
  children: React.ReactNode;
  className?: string;
}

const toneClasses: Record<BadgeTone, string> = {
  neutral: 'nexora-badge--neutral',
  primary: 'nexora-badge--primary',
  cyan: 'nexora-badge--cyan',
  success: 'nexora-badge--success',
  warning: 'nexora-badge--warning',
  danger: 'nexora-badge--danger',
};

const dotColors: Record<BadgeTone, string> = {
  neutral: 'bg-[var(--text-secondary)]',
  primary: 'bg-[var(--accent-primary)]',
  cyan: 'bg-[var(--accent-secondary)]',
  success: 'bg-[var(--success)]',
  warning: 'bg-[var(--warning)]',
  danger: 'bg-[var(--danger)]',
};

export const Badge: React.FC<BadgeProps> = ({
  tone = 'neutral',
  dot = false,
  children,
  className = '',
}) => (
  <span className={`nexora-badge ${toneClasses[tone]} ${className}`}>
    {dot && <span className={`h-1.5 w-1.5 rounded-full ${dotColors[tone]}`} />}
    {children}
  </span>
);
