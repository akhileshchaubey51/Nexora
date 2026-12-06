import React, { useCallback, useEffect, useState } from 'react';
import {
  ShieldCheck,
  Users,
  Video,
  HardDrive,
  Activity,
  FileClock,
  Ban,
  CheckCircle2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../services/api';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Skeleton } from '../components/ui/Skeleton';
import { useToast } from '../components/ui/Toast';

interface AdminOverview {
  metrics: {
    totalUsers: number;
    activeUsers: number;
    suspendedUsers: number;
    totalMeetings: number;
    liveMeetings: number;
    endedMeetings: number;
    avgMeetingMinutes: number;
    totalRooms: number;
    totalMessages: number;
    totalFiles: number;
    storageBytes: number;
  };
  health: {
    status: string;
    uptimeSeconds: number;
    nodeVersion: string;
    memoryRssMb: number;
    cpuLoad1m: string;
    services: Record<string, string>;
  };
  auditLogs: Array<{
    id: string;
    action: string;
    targetType: string;
    targetId: string | null;
    ipAddress: string | null;
    createdAt: string;
    actor: { email: string; profile?: { displayName: string } | null } | null;
  }>;
}

interface AdminUserRow {
  id: string;
  email: string;
  role: string;
  status: string;
  emailVerified: boolean;
  profile: { displayName: string; presenceStatus: string } | null;
  _count: { sessions: number; hostedMeetings: number; messages: number };
}

export const AdminPage: React.FC = () => {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [loading, setLoading] = useState(true);

  const loadAdmin = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, us] = await Promise.all([
        apiRequest<AdminOverview>('/admin/overview'),
        apiRequest<{ users: AdminUserRow[] }>('/admin/users'),
      ]);
      setOverview(ov);
      setUsers(us.users);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Admin access denied',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    if (user?.role === 'PLATFORM_ADMIN') {
      loadAdmin();
    } else {
      setLoading(false);
    }
  }, [user?.role, loadAdmin]);

  if (user?.role !== 'PLATFORM_ADMIN') {
    return (
      <Card className="mx-auto max-w-lg text-center py-12 space-y-3">
        <ShieldCheck className="mx-auto h-10 w-10 text-[var(--danger)]" />
        <h1 className="font-display text-xl font-bold">Platform Administrator Required</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Administrative analytics, user role controls, and audit logs are restricted to{' '}
          <code>PLATFORM_ADMIN</code> accounts and enforced on the server.
        </p>
      </Card>
    );
  }

  const updateUser = async (id: string, patch: { role?: string; status?: string }) => {
    try {
      const res = await apiRequest<{ user: AdminUserRow }>(`/admin/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setUsers((prev) => prev.map((u) => (u.id === id ? { ...u, ...res.user } : u)));
      pushToast({ type: 'success', title: 'User updated' });
      loadAdmin();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Update failed',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  if (loading || !overview) return <Skeleton className="h-96 w-full" />;

  const storageMb = (overview.metrics.storageBytes / (1024 * 1024)).toFixed(2);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <Badge tone="cyan" dot>
            PLATFORM_ADMIN
          </Badge>
          <h1 className="mt-2 font-display text-2xl font-bold">Administration & Security</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Live database telemetry, service health, RBAC user management, and immutable audit logs.
          </p>
        </div>
      </div>

      {/* Metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>Users (Active / Total)</span>
            <Users className="h-4 w-4 text-[var(--accent-primary)]" />
          </div>
          <p className="mt-2 font-display text-3xl font-bold">
            {overview.metrics.activeUsers} / {overview.metrics.totalUsers}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {overview.metrics.suspendedUsers} suspended
          </p>
        </Card>

        <Card>
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>Meetings & Duration</span>
            <Video className="h-4 w-4 text-[var(--accent-secondary)]" />
          </div>
          <p className="mt-2 font-display text-3xl font-bold">
            {overview.metrics.totalMeetings}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {overview.metrics.liveMeetings} live · Avg {overview.metrics.avgMeetingMinutes} min
          </p>
        </Card>

        <Card>
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>Storage Usage</span>
            <HardDrive className="h-4 w-4 text-[var(--success)]" />
          </div>
          <p className="mt-2 font-display text-3xl font-bold">{storageMb} MB</p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {overview.metrics.totalFiles} files · {overview.metrics.totalMessages} messages
          </p>
        </Card>

        <Card>
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>System Health</span>
            <Activity className="h-4 w-4 text-[var(--success)]" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-[var(--success)]">
            {overview.health.status.toUpperCase()}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            RSS {overview.health.memoryRssMb} MB · Up {overview.health.uptimeSeconds}s
          </p>
        </Card>
      </div>

      {/* Service Status */}
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs font-semibold text-[var(--text-secondary)]">
          Infrastructure Services ({overview.health.nodeVersion})
        </span>
        <div className="flex flex-wrap gap-2">
          {Object.entries(overview.health.services).map(([svc, state]) => (
            <Badge
              key={svc}
              tone={state === 'unconfigured' ? 'warning' : 'success'}
              dot
            >
              {svc}: {state}
            </Badge>
          ))}
        </div>
      </Card>

      {/* User & Role Management */}
      <Card padding="none" className="overflow-hidden">
        <div className="border-b border-[var(--border-subtle)] px-5 py-4">
          <h2 className="font-display text-base font-semibold">User & Role Management</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--bg-secondary)] text-[var(--text-secondary)]">
              <tr>
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Activity</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-white/5">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-[var(--text-primary)]">
                      {u.profile?.displayName || u.email}
                    </p>
                    <p className="text-xs text-[var(--text-muted)]">{u.email}</p>
                  </td>
                  <td className="px-4 py-3">
                    <select
                      value={u.role}
                      disabled={u.id === user.id}
                      onChange={(e) => updateUser(u.id, { role: e.target.value })}
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-2 py-1 text-xs"
                    >
                      <option value="STANDARD_USER">STANDARD_USER</option>
                      <option value="MEETING_HOST">MEETING_HOST</option>
                      <option value="TEAM_ADMIN">TEAM_ADMIN</option>
                      <option value="PLATFORM_ADMIN">PLATFORM_ADMIN</option>
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={u.status === 'ACTIVE' ? 'success' : 'danger'}>{u.status}</Badge>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-[var(--text-muted)]">
                    {u._count.hostedMeetings} meetings · {u._count.messages} msgs
                  </td>
                  <td className="px-4 py-3 text-right">
                    {u.id !== user.id &&
                      (u.status === 'ACTIVE' ? (
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => updateUser(u.id, { status: 'SUSPENDED' })}
                          leftIcon={<Ban className="h-3.5 w-3.5" />}
                        >
                          Suspend
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="success"
                          onClick={() => updateUser(u.id, { status: 'ACTIVE' })}
                          leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                        >
                          Activate
                        </Button>
                      ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Audit Logs */}
      <Card padding="none" className="overflow-hidden">
        <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-5 py-4">
          <FileClock className="h-4 w-4 text-[var(--accent-secondary)]" />
          <h2 className="font-display text-base font-semibold">Security Audit Logs</h2>
        </div>
        <div className="max-h-80 overflow-y-auto divide-y divide-[var(--border-subtle)]">
          {overview.auditLogs.map((log) => (
            <div
              key={log.id}
              className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs"
            >
              <div className="flex items-center gap-2.5">
                <Badge tone={log.action.includes('FAILED') || log.action.includes('REUSE') ? 'danger' : 'primary'}>
                  {log.action}
                </Badge>
                <span className="text-[var(--text-primary)]">
                  {log.actor?.profile?.displayName || log.actor?.email || 'System'}
                </span>
                <span className="text-[var(--text-muted)]">
                  → {log.targetType} {log.targetId ? `(${log.targetId.slice(0, 8)})` : ''}
                </span>
              </div>
              <span className="font-mono text-xs text-[var(--text-muted)]">
                {new Date(log.createdAt).toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
};
