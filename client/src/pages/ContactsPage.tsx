import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, MessageSquare, Video, Mail, Users } from 'lucide-react';
import { apiRequest } from '../services/api';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Skeleton } from '../components/ui/Skeleton';
import { EmptyState } from '../components/ui/EmptyState';
import { useToast } from '../components/ui/Toast';

interface ContactUser {
  id: string;
  email: string;
  role: string;
  profile: {
    displayName: string;
    title: string | null;
    bio: string | null;
    presenceStatus: string;
    customStatus: string | null;
    timezone: string;
  } | null;
}

export const ContactsPage: React.FC = () => {
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const [contacts, setContacts] = useState<ContactUser[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await apiRequest<{ contacts: ContactUser[] }>(
          `/users/contacts?q=${encodeURIComponent(query)}`
        );
        setContacts(res.contacts);
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'Failed to load contacts',
          description: err instanceof Error ? err.message : undefined,
        });
      } finally {
        setLoading(false);
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [query, pushToast]);

  const startDm = async (targetUserId: string) => {
    try {
      const res = await apiRequest<{ channel: { id: string } }>('/chat/channels', {
        method: 'POST',
        body: JSON.stringify({ type: 'DIRECT', memberIds: [targetUserId] }),
      });
      navigate(`/messages?channel=${res.channel.id}`);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Unable to open direct message',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const startInstantCall = async (targetName: string) => {
    try {
      const res = await apiRequest<{ meeting: { code: string } }>('/meetings', {
        method: 'POST',
        body: JSON.stringify({
          title: `1:1 Sync with ${targetName}`,
          waitingRoomEnabled: false,
        }),
      });
      navigate(`/meetings/${res.meeting.code}`);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Failed to start call',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold">Contacts Directory</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Live workspace presence, roles, and instant 1:1 messaging or video calls.
          </p>
        </div>
        <div className="w-full sm:w-80">
          <Input
            placeholder="Search by name, title, or email..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            leftIcon={<Search className="h-4 w-4" />}
          />
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-44" />
          ))}
        </div>
      ) : contacts.length === 0 ? (
        <EmptyState
          icon={<Users className="h-5 w-5" />}
          title="No matching contacts"
          description="Try clearing your search filter."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {contacts.map((c) => {
            const status = c.profile?.presenceStatus || 'OFFLINE';
            const tone =
              status === 'ONLINE'
                ? 'success'
                : status === 'IN_MEETING'
                ? 'primary'
                : status === 'AWAY'
                ? 'warning'
                : 'neutral';
            return (
              <Card key={c.id} hoverable className="flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-[var(--accent-primary)] to-[var(--accent-secondary)] font-display text-sm font-bold text-white">
                        {(c.profile?.displayName || c.email).slice(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <h3 className="font-display text-sm font-semibold">
                          {c.profile?.displayName || c.email}
                        </h3>
                        <p className="text-xs text-[var(--text-secondary)]">
                          {c.profile?.title || c.role.replace('_', ' ')}
                        </p>
                      </div>
                    </div>
                    <Badge tone={tone} dot>
                      {status.replace('_', ' ')}
                    </Badge>
                  </div>

                  {c.profile?.bio && (
                    <p className="mt-3 text-xs text-[var(--text-secondary)] line-clamp-2">
                      {c.profile.bio}
                    </p>
                  )}
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                    <Mail className="h-3 w-3" /> {c.email}
                  </p>
                </div>

                <div className="flex gap-2 pt-2 border-t border-[var(--border-subtle)]">
                  <Button
                    size="sm"
                    variant="secondary"
                    className="flex-1"
                    onClick={() => startDm(c.id)}
                    leftIcon={<MessageSquare className="h-3.5 w-3.5" />}
                  >
                    Message
                  </Button>
                  <Button
                    size="sm"
                    className="flex-1"
                    onClick={() => startInstantCall(c.profile?.displayName || c.email)}
                    leftIcon={<Video className="h-3.5 w-3.5" />}
                  >
                    Meet
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};
