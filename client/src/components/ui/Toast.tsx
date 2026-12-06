import React, { createContext, useCallback, useContext, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, CheckCircle2, Info, AlertTriangle, X } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

interface ToastItem {
  id: string;
  type: ToastType;
  title: string;
  description?: string;
}

interface ToastContextValue {
  pushToast: (toast: Omit<ToastItem, 'id'>) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export const useToast = (): ToastContextValue => {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
};

const iconMap: Record<ToastType, React.ReactNode> = {
  success: <CheckCircle2 className="h-4 w-4 text-[var(--success)]" />,
  error: <AlertCircle className="h-4 w-4 text-[var(--danger)]" />,
  warning: <AlertTriangle className="h-4 w-4 text-[var(--warning)]" />,
  info: <Info className="h-4 w-4 text-[var(--info)]" />,
};

const toneBorderMap: Record<ToastType, string> = {
  success: 'border-[#328B58]/60',
  error: 'border-[#E86F68]/60',
  warning: 'border-[#D9F45A]/55',
  info: 'border-[#91CBA3]/45',
};

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastItem, 'id'>) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-4), { ...toast, id }]);
      window.setTimeout(() => dismiss(id), 4500);
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed top-4 right-4 z-[60] flex w-full max-w-md flex-col gap-2.5 pl-4 sm:pl-0"
      >
        <AnimatePresence initial={false}>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: -14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: 24, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 420, damping: 30 }}
              className={`nexora-toast pointer-events-auto flex items-start gap-3 p-4 shadow-2xl ${toneBorderMap[t.type]}`}
            >
              <div className="mt-0.5 shrink-0 scale-110">{iconMap[t.type]}</div>
              <div className="min-w-0 flex-1">
                <p className="text-base font-semibold leading-snug text-[var(--text-primary)]">{t.title}</p>
                {t.description && (
                  <p className="mt-1 text-sm leading-snug text-[var(--text-secondary)]">{t.description}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                aria-label="Dismiss notification"
                className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--surface-highlight)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
};
