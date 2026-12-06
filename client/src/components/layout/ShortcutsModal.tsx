import React from 'react';
import { Modal } from '../ui/Modal';

const SHORTCUTS = [
  { keys: ['Ctrl / Cmd', 'K'], description: 'Open global search & command palette' },
  { keys: ['Ctrl / Cmd', 'Shift', 'M'], description: 'Toggle microphone in active meeting' },
  { keys: ['Ctrl / Cmd', 'Shift', 'V'], description: 'Toggle camera in active meeting' },
  { keys: ['?'], description: 'Open keyboard shortcuts guide' },
  { keys: ['Esc'], description: 'Close active dialog or palette' },
];

export const ShortcutsModal: React.FC<{ open: boolean; onClose: () => void }> = ({
  open,
  onClose,
}) => (
  <Modal
    open={open}
    onClose={onClose}
    title="Keyboard Shortcuts"
    subtitle="Navigate NEXORA faster without leaving your keyboard."
    size="sm"
  >
    <div className="space-y-3">
      {SHORTCUTS.map((s) => (
        <div
          key={s.description}
          className="flex items-center justify-between gap-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/60 px-3.5 py-2.5"
        >
          <span className="text-xs text-[var(--text-secondary)]">{s.description}</span>
          <div className="flex items-center gap-1 shrink-0">
            {s.keys.map((k) => (
              <kbd
                key={k}
                className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-card)] px-2 py-0.5 font-mono text-xs font-medium text-[var(--text-primary)]"
              >
                {k}
              </kbd>
            ))}
          </div>
        </div>
      ))}
    </div>
  </Modal>
);
