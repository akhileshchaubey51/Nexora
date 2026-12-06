import React from 'react';

interface NexoraLogoProps {
  size?: number;
  showWordmark?: boolean;
  className?: string;
}

export const NexoraLogo: React.FC<NexoraLogoProps> = ({
  size = 34,
  showWordmark = true,
  className = '',
}) => {
  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <defs>
          <linearGradient id="nexoraBrandGrad" x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
            <stop offset="0%" style={{ stopColor: 'var(--accent-primary)' }} />
            <stop offset="100%" style={{ stopColor: 'var(--accent-secondary)' }} />
          </linearGradient>
          <linearGradient id="nexoraShellGrad" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
            <stop offset="0%" style={{ stopColor: 'var(--bg-card-elevated)' }} />
            <stop offset="100%" style={{ stopColor: 'var(--bg-primary)' }} />
          </linearGradient>
        </defs>
        <rect
          x="2"
          y="2"
          width="60"
          height="60"
          rx="16"
          fill="url(#nexoraShellGrad)"
          style={{ stroke: 'var(--border-strong)' }}
          strokeWidth="2"
        />
        <path
          d="M19 45V19L45 45V19"
          stroke="url(#nexoraBrandGrad)"
          strokeWidth="5.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="19" cy="19" r="3.8" style={{ fill: 'var(--accent-primary)' }} />
        <circle cx="45" cy="45" r="3.8" style={{ fill: 'var(--accent-secondary)' }} />
        <circle cx="45" cy="19" r="2.8" style={{ fill: 'var(--text-primary)' }} opacity="0.9" />
      </svg>
      {showWordmark && (
        <div className="flex flex-col leading-none">
          <span className="font-display text-lg font-extrabold tracking-tight text-[var(--text-primary)]">
            NEXORA
          </span>
          <span className="text-xs font-semibold tracking-[0.16em] text-[var(--accent-primary)] uppercase">
            Forest Studio
          </span>
        </div>
      )}
    </div>
  );
};
