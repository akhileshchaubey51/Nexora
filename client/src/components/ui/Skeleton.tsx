import React from 'react';

export const Skeleton: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`nexora-skeleton ${className}`} aria-hidden="true" />
);

export const DotsLoader: React.FC<{ label?: string }> = ({ label = 'Loading' }) => (
  <span className="nexora-dots-loader" role="status" aria-label={label}>
    <span />
    <span />
    <span />
  </span>
);

export const WaveLoader: React.FC<{ label?: string }> = ({ label = 'Processing' }) => (
  <span className="nexora-wave-loader" role="status" aria-label={label}>
    <span />
    <span />
    <span />
    <span />
  </span>
);

export const DashboardSkeleton: React.FC = () => (
  <div className="space-y-6">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-2">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-80" />
      </div>
      <div className="flex gap-2">
        <Skeleton className="h-10 w-36" />
        <Skeleton className="h-10 w-32" />
      </div>
    </div>
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {[0, 1, 2, 3].map((idx) => (
        <Skeleton key={idx} className="h-28 w-full" />
      ))}
    </div>
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <Skeleton className="h-72 lg:col-span-2" />
      <Skeleton className="h-72" />
    </div>
  </div>
);
