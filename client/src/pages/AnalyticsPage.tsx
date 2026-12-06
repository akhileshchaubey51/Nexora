import React, { useEffect, useState } from 'react';
import { BarChart3, CheckCircle2, FileText, Video, Info } from 'lucide-react';
import { apiRequest } from '../services/api';
import { Card } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { Skeleton } from '../components/ui/Skeleton';

interface AnalyticsState {
  taskCompletionRate: number;
  completedTasks: number;
  totalTasks: number;
  meetingsCount: number;
  endedMeetingsWithSummary: number;
  endedMeetingsCount: number;
  totalFiles: number;
  totalRooms: number;
}

export const AnalyticsPage: React.FC = () => {
  const [data, setData] = useState<AnalyticsState | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      apiRequest<{
        stats: {
          completedTasksCount: number;
          totalTasksCount: number;
          taskCompletionRate: number;
          totalFilesCount: number;
        };
        activeRooms: unknown[];
      }>('/dashboard'),
      apiRequest<{
        meetings: Array<{ status: string; summary?: unknown }>;
      }>('/meetings'),
    ])
      .then(([dash, meet]) => {
        const ended = meet.meetings.filter((m) => m.status === 'ENDED');
        const withSummary = ended.filter((m) => Boolean(m.summary));
        setData({
          taskCompletionRate: dash.stats.taskCompletionRate,
          completedTasks: dash.stats.completedTasksCount,
          totalTasks: dash.stats.totalTasksCount,
          meetingsCount: meet.meetings.length,
          endedMeetingsCount: ended.length,
          endedMeetingsWithSummary: withSummary.length,
          totalFiles: dash.stats.totalFilesCount,
          totalRooms: dash.activeRooms.length,
        });
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading || !data) return <Skeleton className="h-80 w-full" />;

  // Transparent Meeting Productivity Score derived strictly from real documented DB ratios
  const summaryCoverage =
    data.endedMeetingsCount > 0
      ? Math.round((data.endedMeetingsWithSummary / data.endedMeetingsCount) * 100)
      : 0;
  const productivityScore = Math.round(data.taskCompletionRate * 0.6 + summaryCoverage * 0.4);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">Analytics & Productivity Score</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Transparent metrics computed directly from persisted meetings, summaries, tasks, and files.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-[var(--text-secondary)]">
              Meeting Productivity Score
            </span>
            <BarChart3 className="h-4 w-4 text-[var(--accent-primary)]" />
          </div>
          <p className="font-display text-4xl font-extrabold text-[var(--accent-primary)]">
            {productivityScore}%
          </p>
          <p className="text-xs text-[var(--text-muted)] flex items-start gap-1">
            <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            60% Task Completion ({data.taskCompletionRate}%) + 40% Meeting Summary Coverage (
            {summaryCoverage}%)
          </p>
        </Card>

        <Card className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-[var(--text-secondary)]">Tasks Completed</span>
            <CheckCircle2 className="h-4 w-4 text-[var(--success)]" />
          </div>
          <p className="font-display text-4xl font-extrabold text-[var(--success)]">
            {data.completedTasks} / {data.totalTasks}
          </p>
          <div className="h-2 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full bg-[var(--success)]"
              style={{ width: `${data.taskCompletionRate}%` }}
            />
          </div>
        </Card>

        <Card className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-[var(--text-secondary)]">Meetings & Documentation</span>
            <Video className="h-4 w-4 text-[var(--accent-secondary)]" />
          </div>
          <p className="font-display text-4xl font-extrabold text-[var(--accent-secondary)]">
            {data.meetingsCount}
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            {data.endedMeetingsWithSummary} of {data.endedMeetingsCount} ended sessions documented
          </p>
        </Card>
      </div>

      <Card className="space-y-4">
        <h2 className="font-display text-base font-semibold">Workspace Activity Breakdown</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 text-sm">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/60 p-4">
            <p className="text-xs text-[var(--text-muted)]">Active Focus Rooms</p>
            <p className="mt-1 font-display text-2xl font-bold">{data.totalRooms}</p>
            <Badge tone="primary" className="mt-2">
              Team Collaboration
            </Badge>
          </div>
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/60 p-4">
            <p className="text-xs text-[var(--text-muted)]">Shared Workspace Assets</p>
            <p className="mt-1 font-display text-2xl font-bold">{data.totalFiles}</p>
            <Badge tone="cyan" className="mt-2">
              <FileText className="h-3 w-3" /> Verified Storage
            </Badge>
          </div>
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/60 p-4">
            <p className="text-xs text-[var(--text-muted)]">Summary Coverage</p>
            <p className="mt-1 font-display text-2xl font-bold">{summaryCoverage}%</p>
            <Badge tone="success" className="mt-2">
              Meeting Memory
            </Badge>
          </div>
        </div>
      </Card>
    </div>
  );
};
