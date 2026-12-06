import React, { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Home,
  Video,
  Boxes,
  MessageSquare,
  PenTool,
  FolderOpen,
  Sparkles,
  CheckSquare,
  Calendar,
  Users,
  BarChart3,
  Settings,
  Search,
  Bell,
  Sun,
  Moon,
  ChevronLeft,
  ChevronRight,
  Menu,
  X,
  LogOut,
  Plus,
  WifiOff,
  RefreshCw,
  HelpCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { THEME_PRESETS, useTheme } from '../../context/ThemeContext';
import { useSocket } from '../../context/SocketContext';
import { useNotifications } from '../../context/NotificationContext';
import { apiRequest } from '../../services/api';
import { NexoraLogo } from '../ui/NexoraLogo';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { AuroraBackground, type BackgroundIntensity } from '../ui/AuroraBackground';
import { CommandPalette } from './CommandPalette';
import { ShortcutsModal } from './ShortcutsModal';
import { useToast } from '../ui/Toast';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: Home },
  { to: '/meetings', label: 'Meetings', icon: Video },
  { to: '/messages', label: 'Messages', icon: MessageSquare },
  { to: '/contacts', label: 'Contacts', icon: Users },
  { to: '/calendar', label: 'Calendar', icon: Calendar },
  { to: '/rooms', label: 'Rooms', icon: Boxes },
  { to: '/whiteboard', label: 'Whiteboard', icon: PenTool },
  { to: '/files', label: 'Files', icon: FolderOpen },
  { to: '/ai', label: 'AI Assistant', icon: Sparkles },
  { to: '/tasks', label: 'Tasks', icon: CheckSquare },
  { to: '/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/settings', label: 'Settings', icon: Settings },
];

const MOBILE_BOTTOM_TABS = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/meetings', label: 'Meet', icon: Video },
  { to: '/messages', label: 'Chat', icon: MessageSquare },
  { to: '/tasks', label: 'Tasks', icon: CheckSquare },
];

export const AppShell: React.FC = () => {
  const { user, logout } = useAuth();
  const { theme, preset, setTheme, setPreset, toggleTheme } = useTheme();
  const { connected, reconnecting } = useSocket();
  const { notifications, unreadCount, markAsRead, markAllAsRead } = useNotifications();
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [sidebarExpanded, setSidebarExpanded] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [creatingMeeting, setCreatingMeeting] = useState(false);

  const isInMeetingRoom = /^\/meetings\/[^/]+$/.test(location.pathname);
  const isWhiteboard = location.pathname.startsWith('/whiteboard');
  const bgIntensity: BackgroundIntensity = isInMeetingRoom
    ? 'meeting'
    : isWhiteboard
    ? 'whiteboard'
    : location.pathname.startsWith('/settings')
    ? 'settings'
    : 'dashboard';

  useEffect(() => {
    const savedTheme = user?.preferences?.theme;
    const savedPreset = user?.preferences?.notificationPrefsJson?.themePreset;
    if (savedTheme === 'dark' || savedTheme === 'light') {
      setTheme(savedTheme);
    }
    if (savedPreset && THEME_PRESETS.some((p) => p.id === savedPreset)) {
      setPreset(savedPreset as typeof preset);
    }
  }, [
    user?.id,
    user?.preferences?.theme,
    user?.preferences?.notificationPrefsJson?.themePreset,
    setTheme,
    setPreset,
  ]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }

      if (!isTyping && e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleQuickMeeting = async () => {
    setCreatingMeeting(true);
    try {
      const data = await apiRequest<{ meeting: { code: string } }>('/meetings', {
        method: 'POST',
        body: JSON.stringify({
          title: `${user?.profile?.displayName || 'Quick'}'s Instant Meeting`,
          waitingRoomEnabled: false,
        }),
      });
      navigate(`/meetings/${data.meeting.code}`);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Failed to launch meeting',
        description: err instanceof Error ? err.message : 'Please try again.',
      });
    } finally {
      setCreatingMeeting(false);
    }
  };

  const handleEnableBrowserPush = async () => {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission();
    pushToast({
      type: perm === 'granted' ? 'success' : 'info',
      title: perm === 'granted' ? 'Browser notifications enabled' : 'Notifications permission updated',
    });
  };

  const handleToggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    toggleTheme();
    apiRequest('/users/preferences', {
      method: 'PATCH',
      body: JSON.stringify({ theme: next }),
    }).catch(() => undefined);
  };

  return (
    <div className="nexora-app-shell">
      <a href="#nexora-main" className="nexora-skip-link">
        Skip to content
      </a>
      <AuroraBackground paused={isInMeetingRoom} intensity={bgIntensity} />

      {/* Desktop Compact Forest Sidebar */}
      <motion.aside
        initial={false}
        animate={{ width: sidebarExpanded ? 232 : 76 }}
        transition={{ type: 'spring', stiffness: 360, damping: 32 }}
        className="nexora-sidebar hidden md:flex"
      >
        <div className="flex h-16 items-center justify-between border-b border-[var(--border-subtle)] px-4">
          <Link to="/" className="overflow-hidden">
            <NexoraLogo size={32} showWordmark={sidebarExpanded} />
          </Link>
          <button
            type="button"
            onClick={() => setSidebarExpanded((v) => !v)}
            aria-label={sidebarExpanded ? 'Collapse sidebar' : 'Expand sidebar'}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-highlight)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            {sidebarExpanded ? (
              <ChevronLeft className="h-4 w-4" />
            ) : (
              <ChevronRight className="h-4 w-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-2.5 py-3" aria-label="Primary Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                title={!sidebarExpanded ? item.label : undefined}
                className="nexora-nav-link group"
              >
                {({ isActive }) => (
                  <span
                    data-active={isActive}
                    className="flex w-full items-center gap-3 rounded-xl px-1 py-0.5"
                  >
                    {isActive && (
                      <motion.span
                        layoutId="nexora-sidebar-pill"
                        className="nexora-nav-indicator"
                        style={{ backgroundColor: 'var(--lime-300)' }}
                        transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                      />
                    )}
                    <Icon
                      className={`h-4 w-4 shrink-0 transition-colors ${
                        isActive
                          ? 'text-[var(--accent-primary)]'
                          : 'text-[var(--text-primary)]/80 group-hover:text-[var(--accent-primary)]'
                      }`}
                    />
                    {sidebarExpanded && (
                      <span
                        className={`truncate ${
                          isActive ? 'font-semibold text-[var(--text-primary)]' : ''
                        }`}
                      >
                        {item.label}
                      </span>
                    )}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-[var(--border-subtle)] p-3">
          <div className="flex items-center gap-2.5">
            <div
              className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-bold"
              style={{
                background: 'var(--gradient-brand)',
                color: 'var(--accent-contrast)',
              }}
            >
              {(user?.profile?.displayName || user?.email || 'U').slice(0, 2).toUpperCase()}
              <span
                className={`absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full border-2 border-[var(--bg-secondary)] ${
                  connected ? 'bg-[var(--lime-300)]' : 'bg-[var(--warning)]'
                }`}
              />
            </div>
            {sidebarExpanded && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                  {user?.profile?.displayName || user?.email}
                </p>
                <p className="truncate text-xs text-[var(--text-muted)]">
                  {user?.role.replace('_', ' ')}
                </p>
              </div>
            )}
            {sidebarExpanded && (
              <button
                type="button"
                onClick={logout}
                title="Sign out"
                aria-label="Sign out"
                className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </motion.aside>

      {/* Main Column */}
      <div className="nexora-main-column">
        <header className="nexora-topbar">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation drawer"
              className="shrink-0 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-2 text-[var(--text-primary)] hover:bg-[var(--surface-highlight)] md:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="flex items-center gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/80 px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] transition-colors sm:w-72 cursor-pointer"
            >
              <Search className="h-3.5 w-3.5 shrink-0" />
              <span className="flex-1 truncate text-left">Search workspace...</span>
              <kbd className="hidden sm:inline rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-1.5 py-0.5 font-mono text-xs">
                Ctrl K
              </kbd>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {reconnecting && (
              <Badge tone="warning">
                <RefreshCw className="h-3 w-3 animate-spin" /> Reconnecting
              </Badge>
            )}
            {!connected && !reconnecting && (
              <Badge tone="neutral">
                <WifiOff className="h-3 w-3" /> Syncing
              </Badge>
            )}

            <Button
              size="sm"
              isLoading={creatingMeeting}
              onClick={handleQuickMeeting}
              leftIcon={<Plus className="h-3.5 w-3.5" />}
            >
              <span className="hidden sm:inline">Quick Meeting</span>
              <span className="sm:hidden">Meet</span>
            </Button>

            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              title="Keyboard shortcuts (?)"
              aria-label="Keyboard shortcuts"
              className="hidden sm:flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <HelpCircle className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={handleToggleTheme}
              title="Switch light/dark mode"
              aria-label="Toggle color theme"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {/* Notification Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Notification center"
                className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="nexora-notif-badge-pulse absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-xs font-bold">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              <AnimatePresence>
                {notifOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 8, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 6, scale: 0.96 }}
                    className="nexora-dropdown-menu absolute right-0 mt-2 w-80 sm:w-96 overflow-hidden z-40"
                  >
                    <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
                      <span className="font-display text-sm font-semibold">Notifications</span>
                      <div className="flex items-center gap-2">
                        {typeof Notification !== 'undefined' &&
                          Notification.permission === 'default' && (
                            <button
                              type="button"
                              onClick={handleEnableBrowserPush}
                              className="text-xs text-[var(--accent-secondary)] hover:underline cursor-pointer"
                            >
                              Enable desktop
                            </button>
                          )}
                        <button
                          type="button"
                          onClick={() => markAllAsRead()}
                          className="text-xs text-[var(--accent-primary)] hover:underline cursor-pointer"
                        >
                          Mark all read
                        </button>
                      </div>
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y divide-[var(--border-subtle)]">
                      {notifications.length === 0 ? (
                        <p className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
                          You are all caught up.
                        </p>
                      ) : (
                        notifications.slice(0, 12).map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              markAsRead(n.id);
                              setNotifOpen(false);
                              if (n.link) navigate(n.link);
                            }}
                            className={`w-full px-4 py-3 text-left transition-colors hover:bg-[var(--surface-highlight)] cursor-pointer ${
                              !n.isRead ? 'nexora-notif-unread' : ''
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-xs font-semibold text-[var(--text-primary)]">
                                {n.title}
                              </p>
                              {!n.isRead && (
                                <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[var(--mod-notifications)]" />
                              )}
                            </div>
                            <p className="mt-0.5 text-xs text-[var(--text-secondary)] line-clamp-2">
                              {n.body}
                            </p>
                          </button>
                        ))
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </header>

        <main id="nexora-main" className="nexora-main-content">
          <Outlet />
        </main>
      </div>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 md:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileMenuOpen(false)}
              className="nexora-modal-backdrop"
            />
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 34 }}
              className="relative z-10 flex h-full w-72 flex-col bg-[var(--bg-secondary)] border-r border-[var(--border-subtle)] p-4"
            >
              <div className="flex items-center justify-between pb-4 border-b border-[var(--border-subtle)]">
                <NexoraLogo size={30} />
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-lg p-1.5 text-[var(--text-secondary)]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav className="mt-3 flex-1 space-y-1 overflow-y-auto">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.to === '/'}
                      onClick={() => setMobileMenuOpen(false)}
                      className={({ isActive }) =>
                        `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium ${
                          isActive
                            ? 'bg-[var(--accent-soft)] text-[var(--text-primary)]'
                            : 'text-[var(--text-secondary)]'
                        }`
                      }
                    >
                      <Icon className="h-4 w-4" />
                      <span>{item.label}</span>
                    </NavLink>
                  );
                })}
              </nav>
              <Button variant="danger" size="sm" onClick={logout} leftIcon={<LogOut className="h-4 w-4" />}>
                Sign Out
              </Button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Mobile Bottom Navigation */}
      <nav aria-label="Mobile Bottom Navigation" className="nexora-mobile-bottom-nav md:hidden">
        {MOBILE_BOTTOM_TABS.map((tab) => {
          const Icon = tab.icon;
          return (
            <NavLink
              key={tab.to}
              to={tab.to}
              end={tab.to === '/'}
              className={({ isActive }) =>
                `flex flex-col items-center gap-0.5 px-3 py-1 text-xs font-medium ${
                  isActive ? 'text-[var(--accent-primary)]' : 'text-[var(--text-secondary)]'
                }`
              }
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
            </NavLink>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center gap-0.5 px-3 py-1 text-xs font-medium text-[var(--text-secondary)]"
        >
          <Menu className="h-4 w-4" />
          <span>More</span>
        </button>
      </nav>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onQuickMeeting={handleQuickMeeting}
      />
      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
};
