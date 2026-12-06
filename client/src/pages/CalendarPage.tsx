import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Calendar as CalendarIcon, Clock, Video, Plus, CheckSquare } from 'lucide-react';
import { apiRequest } from '../services/api';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { Skeleton } from '../components/ui/Skeleton';
import { useToast } from '../components/ui/Toast';

interface CalendarMeeting {
  id: string;
  code: string;
  title: string;
  description: string | null;
  status: string;
  scheduledAt: string | null;
  host: { profile?: { displayName: string } | null };
}

interface CalendarTask {
  id: string;
  title: string;
  status: string;
  priority: string;
  dueDate: string | null;
}

export const CalendarPage: React.FC = () => {
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const [meetings, setMeetings] = useState<CalendarMeeting[]>([]);
  const [tasks, setTasks] = useState<CalendarTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const [mRes, tRes] = await Promise.all([
        apiRequest<{ meetings: CalendarMeeting[] }>('/meetings'),
        apiRequest<{ tasks: CalendarTask[] }>('/tasks'),
      ]);
      setMeetings(mRes.meetings);
      setTasks(tRes.tasks.filter((t) => Boolean(t.dueDate)));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load().catch(() => undefined);
  }, []);

  const scheduleMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/meetings', {
        method: 'POST',
        body: JSON.stringify({
          title,
          scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : undefined,
        }),
      });
      setModalOpen(false);
      setTitle('');
      setScheduledAt('');
      pushToast({ type: 'success', title: 'Meeting scheduled on calendar' });
      load();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Scheduling failed',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold">Calendar & Timeline</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Unified view of scheduled meetings and task deadlines across your workspace.
          </p>
        </div>
        <Button onClick={() => setModalOpen(true)} leftIcon={<Plus className="h-4 w-4" />}>
          Schedule Meeting
        </Button>
      </div>

      {loading ? (
        <Skeleton className="h-80 w-full" />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-7 space-y-4">
            <div className="flex items-center gap-2">
              <CalendarIcon className="h-4 w-4 text-[var(--accent-primary)]" />
              <h2 className="font-display text-base font-semibold">Scheduled & Live Sessions</h2>
            </div>
            <div className="space-y-3">
              {meetings.map((m) => (
                <div
                  key={m.id}
                  className="flex flex-col gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/60 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <Badge
                        tone={m.status === 'LIVE' ? 'success' : m.status === 'ENDED' ? 'neutral' : 'cyan'}
                        dot
                      >
                        {m.status}
                      </Badge>
                      <span className="font-mono text-xs text-[var(--text-muted)]">{m.code}</span>
                    </div>
                    <h3 className="mt-1 text-sm font-semibold">{m.title}</h3>
                    <p className="mt-1 flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                      <Clock className="h-3.5 w-3.5" />
                      {m.scheduledAt ? new Date(m.scheduledAt).toLocaleString() : 'Unscheduled'}
                    </p>
                  </div>
                  {m.status !== 'ENDED' && (
                    <Button
                      size="sm"
                      leftIcon={<Video className="h-3.5 w-3.5" />}
                      onClick={() => navigate(`/meetings/${m.code}`)}
                    >
                      Join
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </Card>

          <Card className="lg:col-span-5 space-y-4">
            <div className="flex items-center gap-2">
              <CheckSquare className="h-4 w-4 text-[var(--success)]" />
              <h2 className="font-display text-base font-semibold">Task Deadlines</h2>
            </div>
            <div className="space-y-2.5">
              {tasks.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">No tasks with due dates yet.</p>
              ) : (
                tasks.map((t) => (
                  <div
                    key={t.id}
                    onClick={() => navigate('/tasks')}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 p-3 hover:border-[var(--success)] cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold">{t.title}</p>
                      <Badge tone={t.status === 'DONE' ? 'success' : 'warning'}>{t.status}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-[var(--text-muted)]">
                      Due: {t.dueDate ? new Date(t.dueDate).toLocaleDateString() : '—'}
                    </p>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Schedule New Meeting">
        <form onSubmit={scheduleMeeting} className="space-y-4">
          <Input
            label="Meeting Title"
            required
            placeholder="Design Critique"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <Input
            label="Date & Time"
            type="datetime-local"
            required
            value={scheduledAt}
            onChange={(e) => setScheduledAt(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save to Calendar</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
