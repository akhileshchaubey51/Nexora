import React from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, Loader2, AlertCircle } from 'lucide-react';
import { NexoraEmblem3D } from './NexoraEmblem3D';
import { NexoraLogo } from '../ui/NexoraLogo';
import { Button } from '../ui/Button';
import { AuroraBackground } from '../ui/AuroraBackground';

export interface LoadingStage {
  id: string;
  label: string;
  status: 'pending' | 'active' | 'done' | 'error';
}

interface AppLoaderProps {
  stages: LoadingStage[];
  errorMessage?: string | null;
  onRetry?: () => void;
}

/**
 * Staged initial application loader driven by real asynchronous initialization steps.
 * Uses semantic theme tokens so Oceanic Emerald (or user's selected preset) renders without flash.
 */
export const AppLoader: React.FC<AppLoaderProps> = ({ stages, errorMessage, onRetry }) => {
  const completedCount = stages.filter((s) => s.status === 'done').length;
  const activeStage = stages.find((s) => s.status === 'active') || stages[stages.length - 1];
  const progress = stages.length > 0 ? Math.round((completedCount / stages.length) * 100) : 0;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[var(--bg-primary)] px-6 text-[var(--text-primary)]"
    >
      <AuroraBackground intensity="auth" />
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        className="nexora-frosted relative z-10 flex w-full max-w-md flex-col items-center rounded-3xl p-8 shadow-2xl"
      >
        <NexoraEmblem3D size={124} interactive={false} />
        <div className="mt-2">
          <NexoraLogo size={30} />
        </div>

        <p className="mt-4 text-xs font-medium tracking-wide text-[var(--text-secondary)]">
          {activeStage?.label ?? 'Initializing NEXORA...'}
        </p>

        {/* Actual completion progress bar */}
        <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-highlight)]">
          <motion.div
            className="h-full rounded-full"
            style={{ background: 'var(--gradient-brand)' }}
            initial={{ width: 0 }}
            animate={{ width: `${progress}%` }}
            transition={{ duration: 0.22 }}
          />
        </div>

        <div className="mt-5 w-full space-y-2">
          {stages.map((stage) => (
            <div key={stage.id} className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                {stage.status === 'done' && (
                  <CheckCircle2 className="h-3.5 w-3.5 text-[var(--success)]" />
                )}
                {stage.status === 'active' && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-primary)]" />
                )}
                {stage.status === 'error' && (
                  <AlertCircle className="h-3.5 w-3.5 text-[var(--danger)]" />
                )}
                {stage.status === 'pending' && (
                  <span className="mx-0.5 h-2 w-2 rounded-full bg-[var(--border-strong)]" />
                )}
                <span
                  className={
                    stage.status === 'done'
                      ? 'text-[var(--text-primary)]'
                      : stage.status === 'active'
                      ? 'font-semibold text-[var(--accent-primary)]'
                      : stage.status === 'error'
                      ? 'text-[var(--danger)]'
                      : 'text-[var(--text-muted)]'
                  }
                >
                  {stage.label}
                </span>
              </div>
              <span className="font-mono text-xs uppercase text-[var(--text-muted)]">
                {stage.status}
              </span>
            </div>
          ))}
        </div>

        {errorMessage && (
          <div className="mt-5 w-full rounded-xl border border-[var(--danger)]/35 bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger)]">
            <p>{errorMessage}</p>
            {onRetry && (
              <Button size="sm" variant="danger" onClick={onRetry} className="mt-3 w-full">
                Retry Connection
              </Button>
            )}
          </div>
        )}
      </motion.div>
    </div>
  );
};
