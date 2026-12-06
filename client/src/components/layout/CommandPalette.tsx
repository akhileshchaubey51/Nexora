import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Search,
  Video,
  Users,
  FileText,
  CheckSquare,
  Boxes,
  ArrowRight,
  Loader2,
} from 'lucide-react';
import { apiRequest } from '../../services/api';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onQuickMeeting: () => void;
}

interface SearchResults {
  meetings: Array<{ id: string; code: string; title: string; status: string }>;
  contacts: Array<{ id: string; email: string; profile?: { displayName: string } }>;
  files: Array<{ id: string; originalName: string; sizeBytes: number }>;
  tasks: Array<{ id: string; title: string; status: string; priority: string }>;
  rooms: Array<{ id: string; name: string }>;
}

const QUICK_ROUTES = [
  { label: 'Home Dashboard', path: '/' },
  { label: 'Meetings & Video Hub', path: '/meetings' },
  { label: 'Focus Rooms', path: '/rooms' },
  { label: 'Messages & Channels', path: '/messages' },
  { label: 'Collaborative Whiteboard', path: '/whiteboard' },
  { label: 'Files & Assets', path: '/files' },
  { label: 'AI Assistant & Meeting Memory', path: '/ai' },
  { label: 'Tasks & Kanban', path: '/tasks' },
  { label: 'Calendar Schedule', path: '/calendar' },
  { label: 'Contacts Directory', path: '/contacts' },
  { label: 'Analytics & Insights', path: '/analytics' },
  { label: 'Account & Theme Settings', path: '/settings' },
];

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  onQuickMeeting,
}) => {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<SearchResults | null>(null);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setResults(null);
      return;
    }
    const trimmed = query.trim();
    if (!trimmed) {
      setResults(null);
      return;
    }
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const data = await apiRequest<SearchResults>(
          `/users/search?q=${encodeURIComponent(trimmed)}`
        );
        setResults(data);
      } catch {
        // Ignore transient search failures
      } finally {
        setLoading(false);
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [query, open]);

  const go = (path: string) => {
    onClose();
    navigate(path);
  };

  const filteredRoutes = query.trim()
    ? QUICK_ROUTES.filter((r) => r.label.toLowerCase().includes(query.toLowerCase()))
    : QUICK_ROUTES.slice(0, 6);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="nexora-modal-backdrop"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -8 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="nexora-modal-panel relative z-10 w-full max-w-xl overflow-hidden"
          >
            <div className="flex items-center gap-3 border-b border-[var(--border-subtle)] px-4 py-3.5">
              <Search className="h-4 w-4 text-[var(--text-muted)]" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search meetings, people, files, tasks, rooms, or jump to page..."
                className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              {loading && <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-primary)]" />}
              <kbd className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-1.5 py-0.5 text-xs font-mono text-[var(--text-muted)]">
                ESC
              </kbd>
            </div>

            <div className="max-h-[60vh] overflow-y-auto p-3 space-y-4">
              <div>
                <p className="px-2 pb-1.5 text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                  Quick Actions
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onQuickMeeting();
                  }}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm text-[var(--text-primary)] hover:bg-[var(--accent-soft)] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <Video className="h-4 w-4 text-[var(--mod-video)]" />
                    Start Instant Meeting
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                </button>
              </div>

              {results && (
                <>
                  {results.meetings.length > 0 && (
                    <div>
                      <p className="px-2 pb-1 text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                        Meetings
                      </p>
                      {results.meetings.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => go(`/meetings/${m.code}`)}
                          className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm hover:bg-[var(--surface-highlight)] cursor-pointer"
                        >
                          <span className="flex items-center gap-2.5 text-[var(--text-primary)]">
                            <Video className="h-4 w-4 text-[var(--mod-video)]" />
                            {m.title}
                          </span>
                          <span className="font-mono text-xs text-[var(--text-muted)]">{m.code}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {results.contacts.length > 0 && (
                    <div>
                      <p className="px-2 pb-1 text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                        People
                      </p>
                      {results.contacts.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => go('/contacts')}
                          className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm hover:bg-[var(--surface-highlight)] cursor-pointer"
                        >
                          <span className="flex items-center gap-2.5 text-[var(--text-primary)]">
                            <Users className="h-4 w-4 text-[var(--mod-chat)]" />
                            {c.profile?.displayName || c.email}
                          </span>
                          <span className="text-xs text-[var(--text-muted)]">{c.email}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {results.tasks.length > 0 && (
                    <div>
                      <p className="px-2 pb-1 text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                        Tasks
                      </p>
                      {results.tasks.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => go('/tasks')}
                          className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm hover:bg-[var(--surface-highlight)] cursor-pointer"
                        >
                          <span className="flex items-center gap-2.5 text-[var(--text-primary)]">
                            <CheckSquare className="h-4 w-4 text-[var(--mod-tasks)]" />
                            {t.title}
                          </span>
                          <span className="text-xs text-[var(--text-muted)]">{t.status}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {results.files.length > 0 && (
                    <div>
                      <p className="px-2 pb-1 text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                        Files
                      </p>
                      {results.files.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => go('/files')}
                          className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm hover:bg-[var(--surface-highlight)] cursor-pointer"
                        >
                          <span className="flex items-center gap-2.5 text-[var(--text-primary)]">
                            <FileText className="h-4 w-4 text-[var(--mod-files)]" />
                            {f.originalName}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  {results.rooms.length > 0 && (
                    <div>
                      <p className="px-2 pb-1 text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                        Focus Rooms
                      </p>
                      {results.rooms.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => go(`/rooms?id=${r.id}`)}
                          className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm hover:bg-[var(--surface-highlight)] cursor-pointer"
                        >
                          <span className="flex items-center gap-2.5 text-[var(--text-primary)]">
                            <Boxes className="h-4 w-4 text-[var(--accent-secondary)]" />
                            {r.name}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}

              <div>
                <p className="px-2 pb-1 text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                  Navigate
                </p>
                <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                  {filteredRoutes.map((route) => (
                    <button
                      key={route.path}
                      type="button"
                      onClick={() => go(route.path)}
                      className="flex items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-highlight)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <span>{route.label}</span>
                      <ArrowRight className="h-3 w-3 opacity-60" />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
