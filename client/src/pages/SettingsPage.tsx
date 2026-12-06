import React, { useEffect, useState } from 'react';
import { Monitor, Shield, Trash2, UserCheck, Sun, Moon, Palette } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { apiRequest } from '../services/api';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { useToast } from '../components/ui/Toast';

interface SessionRow {
  id: string;
  deviceName: string | null;
  ipAddress: string | null;
  createdAt: string;
  lastActiveAt: string;
  expiresAt: string;
}

export const SettingsPage: React.FC = () => {
  const { user, refreshUser } = useAuth();
  const { theme, preset, setTheme } = useTheme();
  const { pushToast } = useToast();

  const [displayName, setDisplayName] = useState(user?.profile?.displayName || '');
  const [title, setTitle] = useState(user?.profile?.title || '');
  const [bio, setBio] = useState(user?.profile?.bio || '');
  const [presenceStatus, setPresenceStatus] = useState(user?.profile?.presenceStatus || 'ONLINE');
  const [captionLanguage, setCaptionLanguage] = useState(
    user?.preferences?.captionLanguage || 'en-US'
  );
  const [lowBandwidthDefault, setLowBandwidthDefault] = useState(
    Boolean(user?.preferences?.lowBandwidthDefault)
  );
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string>('');
  const [saving, setSaving] = useState(false);

  const loadSessions = async () => {
    try {
      const res = await apiRequest<{ sessions: SessionRow[]; currentSessionId: string }>(
        '/auth/sessions'
      );
      setSessions(res.sessions);
      setCurrentSessionId(res.currentSessionId);
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    loadSessions();
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await Promise.all([
        apiRequest('/users/profile', {
          method: 'PATCH',
          body: JSON.stringify({ displayName, title, bio, presenceStatus }),
        }),
        apiRequest('/users/preferences', {
          method: 'PATCH',
          body: JSON.stringify({
            theme,
            themePreset: preset,
            captionLanguage,
            lowBandwidthDefault,
          }),
        }),
      ]);
      await refreshUser();
      pushToast({ type: 'success', title: 'Profile, theme & preferences saved' });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Save failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const revokeSession = async (id: string) => {
    try {
      await apiRequest(`/auth/sessions/${id}`, { method: 'DELETE' });
      setSessions((prev) => prev.filter((s) => s.id !== id));
      pushToast({ type: 'info', title: 'Session revoked' });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Could not revoke session',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">Profile, Appearance & Security</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Manage your identity, switch between Forest Emerald Dark and Light mode, and review active
          device sessions.
        </p>
      </div>

      {/* Unified Forest Emerald Appearance Toggle */}
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Palette className="h-4 w-4 text-[var(--accent-primary)]" />
            <div>
              <h2 className="font-display text-base font-semibold">Forest Emerald Theme</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Unified Forest Emerald palette across every module, with Dark & Light appearance.
              </p>
            </div>
          </div>

          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant={theme === 'dark' ? 'primary' : 'secondary'}
              onClick={() => setTheme('dark')}
              leftIcon={<Moon className="h-3.5 w-3.5" />}
            >
              Forest Dark
            </Button>
            <Button
              type="button"
              size="sm"
              variant={theme === 'light' ? 'primary' : 'secondary'}
              onClick={() => setTheme('light')}
              leftIcon={<Sun className="h-3.5 w-3.5" />}
            >
              Forest Light
            </Button>
          </div>
        </div>
      </Card>

      {/* Profile & Collaboration Preferences */}
      <Card>
        <form onSubmit={handleSaveProfile} className="space-y-5">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-4">
            <div className="flex items-center gap-3">
              <div
                className="flex h-12 w-12 items-center justify-center rounded-2xl font-display font-bold"
                style={{
                  background: 'var(--gradient-brand)',
                  color: 'var(--accent-contrast)',
                }}
              >
                {(displayName || user?.email || 'U').slice(0, 2).toUpperCase()}
              </div>
              <div>
                <p className="font-semibold">{user?.email}</p>
                <div className="mt-1 flex items-center gap-2">
                  <Badge tone="primary">{user?.role}</Badge>
                  <Badge tone={user?.emailVerified ? 'success' : 'warning'}>
                    {user?.emailVerified ? 'Verified' : 'Unverified'}
                  </Badge>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Display Name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              required
            />
            <Input label="Job Title" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">Bio</label>
            <textarea
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="nexora-input px-3.5 py-2.5 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                Presence Status
              </label>
              <select
                value={presenceStatus}
                onChange={(e) => setPresenceStatus(e.target.value as typeof presenceStatus)}
                className="nexora-input px-3 py-2.5 text-sm"
              >
                <option value="ONLINE">Online</option>
                <option value="AWAY">Away</option>
                <option value="BUSY">Busy</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                Caption Language
              </label>
              <select
                value={captionLanguage}
                onChange={(e) => setCaptionLanguage(e.target.value)}
                className="nexora-input px-3 py-2.5 text-sm"
              >
                <option value="en-US">English (US)</option>
                <option value="en-GB">English (UK)</option>
                <option value="es-ES">Spanish</option>
                <option value="fr-FR">French</option>
                <option value="de-DE">German</option>
                <option value="hi-IN">Hindi</option>
                <option value="ja-JP">Japanese</option>
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-xs text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={lowBandwidthDefault}
              onChange={(e) => setLowBandwidthDefault(e.target.checked)}
              className="accent-[var(--accent-primary)]"
            />
            Default to Connection Guardian Low-Bandwidth mode when joining meetings
          </label>

          <div className="flex justify-end">
            <Button type="submit" isLoading={saving} leftIcon={<UserCheck className="h-4 w-4" />}>
              Save Profile & Theme Preferences
            </Button>
          </div>
        </form>
      </Card>

      {/* Active Sessions & Device Management */}
      <Card className="space-y-4">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-[var(--mod-security)]" />
          <h2 className="font-display text-base font-semibold">Active Devices & Sessions</h2>
        </div>
        <div className="space-y-2.5">
          {sessions.map((s) => {
            const isCurrent = s.id === currentSessionId;
            return (
              <div
                key={s.id}
                className="flex items-center justify-between gap-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/60 px-4 py-3"
              >
                <div className="flex items-center gap-3">
                  <Monitor className="h-4 w-4 text-[var(--accent-primary)]" />
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-semibold">{s.deviceName || 'Web Session'}</p>
                      {isCurrent && <Badge tone="success">Current</Badge>}
                    </div>
                    <p className="text-xs text-[var(--text-muted)]">
                      IP: {s.ipAddress || 'local'} · Last active:{' '}
                      {new Date(s.lastActiveAt).toLocaleString()}
                    </p>
                  </div>
                </div>
                {!isCurrent && (
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => revokeSession(s.id)}
                    leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                  >
                    Revoke
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
};
