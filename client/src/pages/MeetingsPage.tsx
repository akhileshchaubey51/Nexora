import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Video,
  Plus,
  LogIn,
  Copy,
  Users,
  Calendar,
  ArrowUpRight,
  Lock,
  Mail,
  ClipboardCheck,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import {
  downloadAttendanceCsv,
  downloadAttendancePdf,
  type AttendanceReportPayload,
} from '../utils/attendanceExport';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { Skeleton } from '../components/ui/Skeleton';
import { EmptyState } from '../components/ui/EmptyState';
import { useToast } from '../components/ui/Toast';

interface MeetingItem {
  id: string;
  code: string;
  title: string;
  description: string | null;
  status: 'SCHEDULED' | 'LIVE' | 'ENDED' | 'CANCELLED';
  scheduledAt: string | null;
  isLocked: boolean;
  waitingRoomEnabled: boolean;
  host: { id: string; email: string; profile?: { displayName: string } | null };
  participants: Array<{ id: string }>;
}

export const MeetingsPage: React.FC = () => {
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const [meetings, setMeetings] = useState<MeetingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'ALL' | 'LIVE' | 'SCHEDULED' | 'ENDED'>('ALL');
  const [joinCode, setJoinCode] = useState('');
  const [attendanceMenuId, setAttendanceMenuId] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [waitingRoomEnabled, setWaitingRoomEnabled] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [inviteTarget, setInviteTarget] = useState<MeetingItem | null>(null);
  const [inviteEmail, setInviteEmail] = useState('');

  const loadMeetings = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ meetings: MeetingItem[] }>('/meetings');
      setMeetings(res.meetings);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMeetings().catch(() => undefined);
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiRequest<{ meeting: { code: string } }>('/meetings', {
        method: 'POST',
        body: JSON.stringify({
          title,
          description: description || undefined,
          scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : undefined,
          waitingRoomEnabled,
        }),
      });
      setCreateOpen(false);
      setTitle('');
      setDescription('');
      setScheduledAt('');
      if (!scheduledAt) {
        navigate(`/meetings/${res.meeting.code}`);
      } else {
        pushToast({ type: 'success', title: 'Meeting scheduled', description: res.meeting.code });
        loadMeetings();
      }
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Could not create meeting',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteTarget) return;
    try {
      await apiRequest(`/meetings/${inviteTarget.id}/invite`, {
        method: 'POST',
        body: JSON.stringify({ email: inviteEmail }),
      });
      pushToast({ type: 'success', title: 'Invitation sent', description: inviteEmail });
      setInviteEmail('');
      setInviteTarget(null);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Invite failed',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const copyInviteLink = (code: string) => {
    const url = `${window.location.origin}/meetings/${code}`;
    navigator.clipboard.writeText(url);
    pushToast({ type: 'info', title: 'Invite link copied', description: url });
  };

  const filtered = meetings.filter((m) => (tab === 'ALL' ? true : m.status === tab));

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold">Meetings & Video Studio</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Multi-user WebRTC video conferencing with waiting rooms, screen sharing, and telemetry.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (joinCode.trim()) navigate(`/meetings/${joinCode.trim().toUpperCase()}`);
            }}
            className="flex items-center gap-2"
          >
            <input
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              placeholder="Enter NXR code..."
              className="h-10 w-40 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3 text-xs font-mono uppercase focus:border-[var(--accent-primary)] focus:outline-none"
            />
            <Button type="submit" variant="secondary" leftIcon={<LogIn className="h-4 w-4" />}>
              Join
            </Button>
          </form>
          <Button onClick={() => setCreateOpen(true)} leftIcon={<Plus className="h-4 w-4" />}>
            New Meeting
          </Button>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-2">
        {(['ALL', 'LIVE', 'SCHEDULED', 'ENDED'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`rounded-xl px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              tab === t
                ? 'bg-[var(--accent-primary)] text-white'
                : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-44" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Video className="h-5 w-5" />}
          title="No meetings in this view"
          description="Create an instant meeting or switch your filter tab."
          action={<Button onClick={() => setCreateOpen(true)}>Create Meeting</Button>}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filtered.map((m) => (
            <Card key={m.id} hoverable className="flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge
                      tone={
                        m.status === 'LIVE'
                          ? 'success'
                          : m.status === 'SCHEDULED'
                          ? 'cyan'
                          : 'neutral'
                      }
                      dot
                    >
                      {m.status}
                    </Badge>
                    <span className="font-mono text-xs text-[var(--text-muted)]">{m.code}</span>
                    {m.isLocked && <Lock className="h-3.5 w-3.5 text-[var(--warning)]" />}
                  </div>
                  <button
                    type="button"
                    onClick={() => copyInviteLink(m.code)}
                    title="Copy invite link"
                    className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-white/10 cursor-pointer"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                </div>

                <h3 className="mt-2 font-display text-base font-semibold">{m.title}</h3>
                {m.description && (
                  <p className="mt-1 text-xs text-[var(--text-secondary)] line-clamp-2">
                    {m.description}
                  </p>
                )}

                <div className="mt-3 flex flex-wrap gap-3 text-xs text-[var(--text-muted)]">
                  <span className="flex items-center gap-1">
                    <Calendar className="h-3.5 w-3.5" />
                    {m.scheduledAt ? new Date(m.scheduledAt).toLocaleString() : 'Instant'}
                  </span>
                  <span className="flex items-center gap-1">
                    <Users className="h-3.5 w-3.5" />
                    {m.participants.length} participants
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setInviteTarget(m)}
                    leftIcon={<Mail className="h-3.5 w-3.5" />}
                  >
                    Invite
                  </Button>
                  <div className="relative">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setAttendanceMenuId((prev) => (prev === m.id ? null : m.id))
                      }
                      leftIcon={<ClipboardCheck className="h-3.5 w-3.5" />}
                    >
                      Attendance ▾
                    </Button>
                    {attendanceMenuId === m.id && (
                      <div className="absolute bottom-10 left-0 z-30 w-44 rounded-xl border border-[#D9F45A]/30 bg-[#0D3824] p-1.5 shadow-xl">
                        <button
                          type="button"
                          onClick={async () => {
                            setAttendanceMenuId(null);
                            try {
                              const report = await apiRequest<AttendanceReportPayload>(
                                `/meetings/${m.id}/attendance`
                              );
                              downloadAttendanceCsv(report);
                              pushToast({
                                type: 'success',
                                title: 'Excel Sheet (.csv) downloaded',
                                description: `Attended: ${report.summary.totalAttended} · Present: ${report.summary.currentlyPresent}`,
                              });
                            } catch (err) {
                              pushToast({
                                type: 'error',
                                title: 'Attendance unavailable',
                                description: err instanceof Error ? err.message : undefined,
                              });
                            }
                          }}
                          className="block w-full rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold text-[#F5F8F2] hover:bg-[#238653] cursor-pointer"
                        >
                          Excel Sheet (.csv)
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            setAttendanceMenuId(null);
                            try {
                              const report = await apiRequest<AttendanceReportPayload>(
                                `/meetings/${m.id}/attendance`
                              );
                              downloadAttendancePdf(report);
                              pushToast({
                                type: 'success',
                                title: 'PDF Report (.pdf) downloaded',
                                description: `Attended: ${report.summary.totalAttended} · Present: ${report.summary.currentlyPresent}`,
                              });
                            } catch (err) {
                              pushToast({
                                type: 'error',
                                title: 'Attendance unavailable',
                                description: err instanceof Error ? err.message : undefined,
                              });
                            }
                          }}
                          className="mt-0.5 block w-full rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold text-[#F5F8F2] hover:bg-[#238653] cursor-pointer"
                        >
                          PDF Report (.pdf)
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                {m.status !== 'ENDED' ? (
                  <Button
                    size="sm"
                    onClick={() => navigate(`/meetings/${m.code}`)}
                    rightIcon={<ArrowUpRight className="h-3.5 w-3.5" />}
                  >
                    Enter Studio
                  </Button>
                ) : (
                  <Button size="sm" variant="secondary" onClick={() => navigate('/ai')}>
                    View Memory
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Create Meeting Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Meeting"
        subtitle="Configure room security and waiting room admission."
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <Input
            label="Meeting Title"
            required
            placeholder="Product Roadmap Sync"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <Input
            label="Description (optional)"
            placeholder="Goals and agenda..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <Input
            label="Schedule Date & Time (optional — leave blank for instant room)"
            type="datetime-local"
            value={scheduledAt}
            onChange={(e) => setScheduledAt(e.target.value)}
          />
          <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={waitingRoomEnabled}
              onChange={(e) => setWaitingRoomEnabled(e.target.checked)}
              className="accent-[var(--accent-primary)]"
            />
            Enable Waiting Room (host must admit non-host participants)
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={submitting}>
              {scheduledAt ? 'Schedule' : 'Start Meeting'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Invite Modal */}
      <Modal
        open={Boolean(inviteTarget)}
        onClose={() => setInviteTarget(null)}
        title={`Invite to ${inviteTarget?.title || ''}`}
        size="sm"
      >
        <form onSubmit={handleInvite} className="space-y-4">
          <Input
            label="Participant Email"
            type="email"
            required
            placeholder="colleague@company.com"
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setInviteTarget(null)}>
              Cancel
            </Button>
            <Button type="submit">Send Invitation</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
