import React, { useCallback, useEffect, useState } from 'react';
import {
  Sparkles,
  Search,
  Send,
  AlertCircle,
  CheckCircle2,
  ListChecks,
  Clock,
  Plus,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Input } from '../components/ui/Input';
import { EmptyState } from '../components/ui/EmptyState';
import { Skeleton, WaveLoader } from '../components/ui/Skeleton';
import { useToast } from '../components/ui/Toast';

interface MemoryItem {
  id: string;
  meetingId: string;
  summaryText: string;
  keyPointsJson: string[];
  decisionsJson: string[];
  actionItemsJson: Array<{ title: string; assignee?: string; priority?: string }>;
  followUpsJson: string[];
  providerName: string;
  generatedAt: string;
  meeting: {
    id: string;
    code: string;
    title: string;
    endedAt: string | null;
    transcript?: {
      segmentsJson: Array<{ speaker: string; text: string; timestamp: string }>;
    } | null;
  };
}

interface AiStatus {
  configured: boolean;
  provider: string | null;
  capabilities: {
    liveBrowserCaptions: boolean;
    aiSummary: boolean;
    meetingMemoryQa: boolean;
    captionTranslation: boolean;
  };
}

export const AiAssistantPage: React.FC = () => {
  const { pushToast } = useToast();
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [meetingsWithTranscripts, setMeetingsWithTranscripts] = useState<
    Array<{ id: string; code: string; title: string; transcript?: unknown; summary?: unknown }>
  >([]);
  const [query, setQuery] = useState('');
  const [question, setQuestion] = useState('');
  const [qaAnswer, setQaAnswer] = useState<{ answer: string; provider?: string } | null>(null);
  const [asking, setAsking] = useState(false);
  const [loading, setLoading] = useState(true);
  const [generatingId, setGeneratingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, mRes, meetRes] = await Promise.all([
        apiRequest<AiStatus>('/ai/status'),
        apiRequest<{ memories: MemoryItem[] }>(
          `/ai/memory${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ''}`
        ),
        apiRequest<{ meetings: typeof meetingsWithTranscripts }>('/meetings'),
      ]);
      setStatus(sRes);
      setMemories(mRes.memories);
      setMeetingsWithTranscripts(
        meetRes.meetings.filter((m) => Boolean(m.transcript) && !m.summary)
      );
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    const t = window.setTimeout(() => loadData().catch(() => undefined), 180);
    return () => window.clearTimeout(t);
  }, [loadData]);

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    setAsking(true);
    setQaAnswer(null);
    try {
      const res = await apiRequest<{ answer: string; provider?: string }>('/ai/memory/ask', {
        method: 'POST',
        body: JSON.stringify({ question: question.trim() }),
      });
      setQaAnswer(res);
    } catch (err) {
      pushToast({
        type: 'warning',
        title: 'AI Query Unavailable',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setAsking(false);
    }
  };

  const handleSummarize = async (meetingId: string) => {
    setGeneratingId(meetingId);
    try {
      await apiRequest(`/ai/meetings/${meetingId}/summarize`, { method: 'POST' });
      pushToast({ type: 'success', title: 'Meeting summary generated' });
      await loadData();
    } catch (err) {
      pushToast({
        type: 'warning',
        title: 'Summary generation unavailable',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setGeneratingId(null);
    }
  };

  const createTaskFromAction = async (
    meetingId: string,
    action: { title: string; priority?: string }
  ) => {
    try {
      await apiRequest('/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: action.title,
          meetingId,
          priority:
            action.priority && ['LOW', 'MEDIUM', 'HIGH', 'URGENT'].includes(action.priority)
              ? action.priority
              : 'MEDIUM',
        }),
      });
      pushToast({ type: 'success', title: 'Action item added to Tasks', description: action.title });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Failed to create task',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display text-2xl font-bold">AI Assistant & Meeting Memory</h1>
            {status && (
              <Badge tone={status.configured ? 'success' : 'warning'} dot>
                {status.configured ? status.provider : 'AI Provider Unconfigured'}
              </Badge>
            )}
          </div>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Searchable archive of meeting transcripts, verified decisions, and AI-extracted action
            items.
          </p>
        </div>
        <div className="w-full sm:w-72">
          <Input
            placeholder="Search Meeting Memory..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            leftIcon={<Search className="h-4 w-4" />}
          />
        </div>
      </div>

      {status && !status.configured && (
        <div className="flex items-start gap-3 rounded-2xl border border-[var(--warning)]/35 bg-[var(--warning-soft)] p-4 text-xs text-[var(--warning)]">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">AI Provider Not Configured (Honest Offline Mode)</p>
            <p className="mt-0.5 text-[var(--text-secondary)]">
              Add <code>GEMINI_API_KEY</code> or <code>OPENAI_API_KEY</code> in{' '}
              <code>server/.env</code> to enable live AI summarization, Meeting Memory Q&A, and
              caption translation. Browser live speech captions and seeded/recorded transcripts
              remain fully available.
            </p>
          </div>
        </div>
      )}

      {/* Ask Meeting Memory */}
      <Card className="nexora-mod-ai space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="nexora-ai-pulse" aria-hidden="true" />
            <Sparkles className="h-4 w-4 text-[var(--mod-ai)]" />
            <h2 className="font-display text-base font-semibold">Ask Meeting Memory</h2>
          </div>
          {asking && <WaveLoader label="AI processing" />}
        </div>
        <form onSubmit={handleAsk} className="flex flex-col gap-2 sm:flex-row">
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask a question across your authorized meeting summaries & decisions..."
            className="h-10 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3.5 text-sm focus:border-[var(--accent-primary)] focus:outline-none"
          />
          <Button type="submit" isLoading={asking} leftIcon={<Send className="h-4 w-4" />}>
            Ask Memory
          </Button>
        </form>
        {qaAnswer && (
          <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--accent-soft)] p-4 text-sm space-y-1">
            <p className="whitespace-pre-wrap">{qaAnswer.answer}</p>
            {qaAnswer.provider && (
              <p className="text-xs text-[var(--text-muted)]">Provider: {qaAnswer.provider}</p>
            )}
          </div>
        )}
      </Card>

      {/* Pending Transcripts ready for Summarization */}
      {meetingsWithTranscripts.length > 0 && (
        <Card className="space-y-3">
          <h2 className="font-display text-sm font-semibold">
            Recorded Transcripts Ready for AI Summarization
          </h2>
          <div className="flex flex-wrap gap-2">
            {meetingsWithTranscripts.map((m) => (
              <Button
                key={m.id}
                size="sm"
                variant="secondary"
                isLoading={generatingId === m.id}
                onClick={() => handleSummarize(m.id)}
              >
                Summarize {m.title} ({m.code})
              </Button>
            ))}
          </div>
        </Card>
      )}

      {/* Memory Cards */}
      {loading ? (
        <Skeleton className="h-72 w-full" />
      ) : memories.length === 0 ? (
        <EmptyState
          icon={<Sparkles className="h-5 w-5" />}
          title="No meeting summaries found"
          description="Enable live captions in a meeting or clear your search filter."
        />
      ) : (
        <div className="space-y-4">
          {memories.map((mem) => (
            <Card key={mem.id} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Badge tone="cyan">{mem.meeting.code}</Badge>
                    <Badge tone="neutral">{mem.providerName}</Badge>
                  </div>
                  <h3 className="mt-1 font-display text-lg font-bold">{mem.meeting.title}</h3>
                </div>
                <span className="text-xs text-[var(--text-muted)]">
                  {new Date(mem.generatedAt).toLocaleString()}
                </span>
              </div>

              <p className="text-sm text-[var(--text-primary)] leading-relaxed">
                {mem.summaryText}
              </p>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {Array.isArray(mem.keyPointsJson) && mem.keyPointsJson.length > 0 && (
                  <div className="rounded-xl bg-[var(--bg-secondary)]/60 p-3.5 space-y-1.5">
                    <p className="text-xs font-semibold text-[var(--accent-secondary)]">Main Discussion Points</p>
                    <ul className="list-disc pl-4 space-y-1 text-xs text-[var(--text-secondary)]">
                      {mem.keyPointsJson.map((kp, i) => (
                        <li key={i}>{kp}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {Array.isArray(mem.decisionsJson) && mem.decisionsJson.length > 0 && (
                  <div className="rounded-xl bg-[var(--bg-secondary)]/60 p-3.5 space-y-1.5">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--success)]">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Decisions Tracked
                    </p>
                    <ul className="list-disc pl-4 space-y-1 text-xs text-[var(--text-secondary)]">
                      {mem.decisionsJson.map((d, i) => (
                        <li key={i}>{d}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {Array.isArray(mem.actionItemsJson) && mem.actionItemsJson.length > 0 && (
                <div className="space-y-2">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-primary)]">
                    <ListChecks className="h-3.5 w-3.5" /> Action Items
                  </p>
                  <div className="space-y-2">
                    {mem.actionItemsJson.map((item, i) => (
                      <div
                        key={i}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 px-3 py-2 text-xs"
                      >
                        <span>
                          <strong>{item.title}</strong>
                          {item.assignee ? ` — ${item.assignee}` : ''}
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => createTaskFromAction(mem.meetingId, item)}
                          leftIcon={<Plus className="h-3 w-3" />}
                        >
                          Add to Tasks
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {mem.meeting.transcript?.segmentsJson &&
                mem.meeting.transcript.segmentsJson.length > 0 && (
                  <details className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 p-3">
                    <summary className="cursor-pointer text-xs font-semibold text-[var(--text-secondary)]">
                      Speaker-Labelled Transcript ({mem.meeting.transcript.segmentsJson.length}{' '}
                      segments)
                    </summary>
                    <div className="mt-3 space-y-2">
                      {mem.meeting.transcript.segmentsJson.map((seg, i) => (
                        <div key={i} className="text-xs flex gap-2">
                          <span className="font-mono text-xs text-[var(--text-muted)] shrink-0 flex items-center gap-1">
                            <Clock className="h-3 w-3" /> {seg.timestamp}
                          </span>
                          <p>
                            <strong className="text-[var(--accent-secondary)]">{seg.speaker}:</strong> {seg.text}
                          </p>
                        </div>
                      ))}
                    </div>
                  </details>
                )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};
