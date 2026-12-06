import React, { useCallback, useEffect, useState } from 'react';
import { Plus, LayoutGrid, List, Trash2, MessageSquare, Calendar } from 'lucide-react';
import { apiRequest } from '../services/api';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { Skeleton } from '../components/ui/Skeleton';
import { useToast } from '../components/ui/Toast';

type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'IN_REVIEW' | 'DONE';
type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';

interface TaskItem {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
  project: { id: string; name: string; color: string } | null;
  assignee: { id: string; email: string; profile?: { displayName: string } | null } | null;
  comments: Array<{
    id: string;
    content: string;
    createdAt: string;
    author: { profile?: { displayName: string } | null };
  }>;
}

const COLUMNS: Array<{ status: TaskStatus; label: string; color: string }> = [
  { status: 'TODO', label: 'To Do', color: '#B7CDBB' },
  { status: 'IN_PROGRESS', label: 'In Progress', color: '#91CBA3' },
  { status: 'IN_REVIEW', label: 'In Review', color: '#E8C547' },
  { status: 'DONE', label: 'Done', color: '#D9F45A' },
];

export const TasksPage: React.FC = () => {
  const { pushToast } = useToast();
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [projects, setProjects] = useState<Array<{ id: string; name: string }>>([]);
  const [contacts, setContacts] = useState<Array<{ id: string; email: string; profile?: { displayName: string } | null }>>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<'kanban' | 'list'>('kanban');

  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('MEDIUM');
  const [dueDate, setDueDate] = useState('');
  const [projectId, setProjectId] = useState('');
  const [assigneeId, setAssigneeId] = useState('');

  const [detailTask, setDetailTask] = useState<TaskItem | null>(null);
  const [commentText, setCommentText] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [tRes, pRes, cRes] = await Promise.all([
        apiRequest<{ tasks: TaskItem[] }>('/tasks'),
        apiRequest<{ projects: Array<{ id: string; name: string }> }>('/tasks/projects'),
        apiRequest<{ contacts: typeof contacts }>('/users/contacts'),
      ]);
      setTasks(tRes.tasks);
      setProjects(pRes.projects);
      setContacts(cRes.contacts);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll().catch(() => undefined);
  }, [loadAll]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ task: TaskItem }>('/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title,
          description: description || undefined,
          priority,
          dueDate: dueDate ? new Date(dueDate).toISOString() : null,
          projectId: projectId || null,
          assigneeId: assigneeId || null,
        }),
      });
      setTasks((prev) => [res.task, ...prev]);
      setCreateOpen(false);
      setTitle('');
      setDescription('');
      setDueDate('');
      pushToast({ type: 'success', title: 'Task created' });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Task creation failed',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const updateStatus = async (taskId: string, status: TaskStatus) => {
    try {
      const res = await apiRequest<{ task: TaskItem }>(`/tasks/${taskId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setTasks((prev) => prev.map((t) => (t.id === taskId ? res.task : t)));
      if (detailTask?.id === taskId) setDetailTask(res.task);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Failed to update task',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const addComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailTask || !commentText.trim()) return;
    const res = await apiRequest<{ comment: TaskItem['comments'][number] }>(
      `/tasks/${detailTask.id}/comments`,
      { method: 'POST', body: JSON.stringify({ content: commentText.trim() }) }
    );
    const updated = { ...detailTask, comments: [...detailTask.comments, res.comment] };
    setDetailTask(updated);
    setTasks((prev) => prev.map((t) => (t.id === detailTask.id ? updated : t)));
    setCommentText('');
  };

  const deleteTask = async (taskId: string) => {
    try {
      await apiRequest(`/tasks/${taskId}`, { method: 'DELETE' });
      setTasks((prev) => prev.filter((t) => t.id !== taskId));
      setDetailTask(null);
      pushToast({ type: 'info', title: 'Task deleted' });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Cannot delete task',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold">Tasks & Productivity</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Kanban and list workflows persisted to PostgreSQL with real-time assignment alerts.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={view === 'kanban' ? 'primary' : 'secondary'}
            onClick={() => setView('kanban')}
            leftIcon={<LayoutGrid className="h-3.5 w-3.5" />}
          >
            Kanban
          </Button>
          <Button
            size="sm"
            variant={view === 'list' ? 'primary' : 'secondary'}
            onClick={() => setView('list')}
            leftIcon={<List className="h-3.5 w-3.5" />}
          >
            List
          </Button>
          <Button onClick={() => setCreateOpen(true)} leftIcon={<Plus className="h-4 w-4" />}>
            New Task
          </Button>
        </div>
      </div>

      {loading ? (
        <Skeleton className="h-96 w-full" />
      ) : view === 'kanban' ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {COLUMNS.map((col) => {
            const colTasks = tasks.filter((t) => t.status === col.status);
            return (
              <div
                key={col.status}
                className="flex flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/55 p-3.5 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: col.color }}
                    />
                    <h2 className="font-display text-sm font-semibold">{col.label}</h2>
                  </div>
                  <Badge tone="neutral">{colTasks.length}</Badge>
                </div>

                <div className="space-y-2.5">
                  {colTasks.map((task) => (
                    <Card
                      key={task.id}
                      hoverable
                      padding="sm"
                      onClick={() => setDetailTask(task)}
                      className="cursor-pointer space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <Badge
                          tone={
                            task.priority === 'URGENT'
                              ? 'danger'
                              : task.priority === 'HIGH'
                              ? 'warning'
                              : 'cyan'
                          }
                        >
                          {task.priority}
                        </Badge>
                        {task.project && (
                          <span className="text-xs text-[var(--text-muted)]">
                            {task.project.name}
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-semibold leading-snug">{task.title}</p>
                      <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                        <span>
                          {task.assignee?.profile?.displayName || 'Unassigned'}
                        </span>
                        <span className="flex items-center gap-1">
                          <MessageSquare className="h-3 w-3" /> {task.comments.length}
                        </span>
                      </div>
                      <div
                        className="flex gap-1 pt-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <select
                          value={task.status}
                          onChange={(e) => updateStatus(task.id, e.target.value as TaskStatus)}
                          className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-2 py-1 text-xs"
                        >
                          {COLUMNS.map((c) => (
                            <option key={c.status} value={c.status}>
                              Move to {c.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </Card>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <Card padding="none" className="overflow-hidden">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-xs text-[var(--text-secondary)]">
              <tr>
                <th className="px-4 py-3">Task</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Priority</th>
                <th className="px-4 py-3">Assignee</th>
                <th className="px-4 py-3">Due</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {tasks.map((t) => (
                <tr
                  key={t.id}
                  onClick={() => setDetailTask(t)}
                  className="hover:bg-white/5 cursor-pointer"
                >
                  <td className="px-4 py-3 font-medium">{t.title}</td>
                  <td className="px-4 py-3">
                    <Badge tone={t.status === 'DONE' ? 'success' : 'cyan'}>{t.status}</Badge>
                  </td>
                  <td className="px-4 py-3">{t.priority}</td>
                  <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">
                    {t.assignee?.profile?.displayName || 'Unassigned'}
                  </td>
                  <td className="px-4 py-3 text-xs text-[var(--text-muted)]">
                    {t.dueDate ? new Date(t.dueDate).toLocaleDateString() : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {/* Create Task Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Task">
        <form onSubmit={handleCreate} className="space-y-4">
          <Input
            label="Task Title"
            required
            placeholder="Review security audit checklist"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Description
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3.5 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3 py-2 text-xs"
              >
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
                <option value="URGENT">Urgent</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Project</label>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3 py-2 text-xs"
              >
                <option value="">None</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Assignee</label>
              <select
                value={assigneeId}
                onChange={(e) => setAssigneeId(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3 py-2 text-xs"
              >
                <option value="">Unassigned</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.profile?.displayName || c.email}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <Input
            label="Due Date"
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create Task</Button>
          </div>
        </form>
      </Modal>

      {/* Task Detail & Comments Modal */}
      <Modal
        open={Boolean(detailTask)}
        onClose={() => setDetailTask(null)}
        title={detailTask?.title}
      >
        {detailTask && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-2">
                <Badge tone="primary">{detailTask.priority}</Badge>
                <Badge tone="cyan">{detailTask.status}</Badge>
                {detailTask.dueDate && (
                  <Badge tone="neutral">
                    <Calendar className="h-3 w-3" />{' '}
                    {new Date(detailTask.dueDate).toLocaleDateString()}
                  </Badge>
                )}
              </div>
              <Button
                size="sm"
                variant="danger"
                onClick={() => deleteTask(detailTask.id)}
                leftIcon={<Trash2 className="h-3.5 w-3.5" />}
              >
                Delete
              </Button>
            </div>

            {detailTask.description && (
              <p className="text-sm text-[var(--text-secondary)]">{detailTask.description}</p>
            )}

            <div className="border-t border-[var(--border-subtle)] pt-3 space-y-3">
              <p className="text-xs font-semibold">Comments ({detailTask.comments.length})</p>
              <div className="max-h-48 space-y-2 overflow-y-auto">
                {detailTask.comments.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-xl bg-[var(--bg-secondary)]/70 px-3 py-2 text-xs"
                  >
                    <span className="font-semibold text-[var(--accent-secondary)]">
                      {c.author.profile?.displayName || 'Member'}:{' '}
                    </span>
                    <span>{c.content}</span>
                  </div>
                ))}
              </div>
              <form onSubmit={addComment} className="flex gap-2">
                <input
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Write a comment..."
                  className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3 py-2 text-xs"
                />
                <Button size="sm" type="submit">
                  Post
                </Button>
              </form>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
