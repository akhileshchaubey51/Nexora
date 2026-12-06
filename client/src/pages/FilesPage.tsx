import React, { useCallback, useEffect, useState } from 'react';
import {
  UploadCloud,
  Search,
  Download,
  Trash2,
  Eye,
  FileText,
  Image as ImageIcon,
  ShieldCheck,
} from 'lucide-react';
import { apiRequest, getAccessToken, uploadFileWithProgress } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { EmptyState } from '../components/ui/EmptyState';
import { Skeleton } from '../components/ui/Skeleton';
import { useToast } from '../components/ui/Toast';

interface FileItem {
  id: string;
  ownerId: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  visibility: string;
  folderName: string;
  sha256: string | null;
  createdAt: string;
  owner: { id: string; email: string; profile?: { displayName: string } | null };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const FilesPage: React.FC = () => {
  const { user } = useAuth();
  const { pushToast } = useToast();

  const [files, setFiles] = useState<FileItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [dragging, setDragging] = useState(false);
  const [uploadStats, setUploadStats] = useState<{
    filename: string;
    loaded: number;
    total: number;
  } | null>(null);
  const [visibility, setVisibility] = useState<'TEAM' | 'PRIVATE' | 'ORGANIZATION'>('TEAM');
  const [previewItem, setPreviewItem] = useState<{
    file: FileItem;
    objectUrl: string;
    textContent?: string;
  } | null>(null);

  const loadFiles = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ files: FileItem[] }>(
        `/files${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ''}`
      );
      setFiles(res.files);
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    const t = window.setTimeout(() => loadFiles().catch(() => undefined), 160);
    return () => window.clearTimeout(t);
  }, [loadFiles]);

  const handleUpload = async (file: File) => {
    const form = new FormData();
    form.append('file', file);
    form.append('visibility', visibility);
    setUploadStats({ filename: file.name, loaded: 0, total: file.size });

    try {
      await uploadFileWithProgress('/files/upload', form, (loaded, total) => {
        setUploadStats({ filename: file.name, loaded, total });
      });
      pushToast({ type: 'success', title: 'File uploaded securely', description: file.name });
      await loadFiles();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Upload rejected',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setUploadStats(null);
    }
  };

  const handleDownload = async (file: FileItem) => {
    const res = await fetch(`/api/v1/files/${file.id}/download`, {
      credentials: 'include',
      headers: { Authorization: `Bearer ${getAccessToken() || ''}` },
    });
    if (!res.ok) {
      pushToast({ type: 'error', title: 'Download failed' });
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.originalName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePreview = async (file: FileItem) => {
    const res = await fetch(`/api/v1/files/${file.id}/download?inline=1`, {
      credentials: 'include',
      headers: { Authorization: `Bearer ${getAccessToken() || ''}` },
    });
    if (!res.ok) {
      pushToast({ type: 'error', title: 'Preview unavailable' });
      return;
    }
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    let textContent: string | undefined;
    if (file.mimeType.startsWith('text/') || file.mimeType === 'application/json') {
      textContent = await blob.text();
    }
    setPreviewItem({ file, objectUrl, textContent });
  };

  const handleDelete = async (file: FileItem) => {
    try {
      await apiRequest(`/files/${file.id}`, { method: 'DELETE' });
      setFiles((prev) => prev.filter((f) => f.id !== file.id));
      pushToast({ type: 'info', title: 'File deleted', description: file.originalName });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Permission denied',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold">Files & Asset Vault</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Private server-validated uploads with SHA-256 verification and role-based access control.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={visibility}
            onChange={(e) => setVisibility(e.target.value as typeof visibility)}
            className="h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3 text-xs"
          >
            <option value="TEAM">Shared with Team</option>
            <option value="ORGANIZATION">Organization Wide</option>
            <option value="PRIVATE">Private (Only Me)</option>
          </select>
          <div className="w-60">
            <Input
              placeholder="Search files..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              leftIcon={<Search className="h-4 w-4" />}
            />
          </div>
        </div>
      </div>

      {/* Drag & Drop Upload Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const f = e.dataTransfer.files?.[0];
          if (f) handleUpload(f);
        }}
        className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center transition-colors ${
          dragging
            ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
            : 'border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50'
        }`}
      >
        <UploadCloud className="h-8 w-8 text-[var(--accent-secondary)]" />
        <p className="mt-2 text-sm font-semibold">Drag & drop files here, or browse from disk</p>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          Allowed: PNG, JPG, WEBP, GIF, PDF, TXT, MD, CSV, JSON, DOCX, XLSX, PPTX, ZIP (max 25 MB)
        </p>
        <label className="mt-4">
          <span className="inline-flex h-9 items-center justify-center rounded-xl bg-[var(--accent-primary)] px-4 text-xs font-medium text-white hover:brightness-110 cursor-pointer">
            Choose File to Upload
          </span>
          <input
            type="file"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleUpload(f);
              e.target.value = '';
            }}
          />
        </label>

        {uploadStats && (
          <div className="mt-4 w-full max-w-md space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="truncate">{uploadStats.filename}</span>
              <span className="font-mono">
                {formatBytes(uploadStats.loaded)} / {formatBytes(uploadStats.total)}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full bg-gradient-to-r from-[var(--accent-primary)] to-[var(--accent-secondary)] transition-all"
                style={{
                  width: `${
                    uploadStats.total > 0
                      ? Math.round((uploadStats.loaded / uploadStats.total) * 100)
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>
        )}
      </div>

      {loading ? (
        <Skeleton className="h-64 w-full" />
      ) : files.length === 0 ? (
        <EmptyState
          icon={<ShieldCheck className="h-5 w-5" />}
          title="No files uploaded yet"
          description="Upload images, PDFs, or workspace documents above."
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {files.map((file) => {
            const canDelete =
              file.ownerId === user?.id ||
              user?.role === 'PLATFORM_ADMIN' ||
              user?.role === 'TEAM_ADMIN';
            const canPreview =
              file.mimeType.startsWith('image/') ||
              file.mimeType === 'application/pdf' ||
              file.mimeType.startsWith('text/') ||
              file.mimeType === 'application/json';

            return (
              <Card key={file.id} hoverable className="flex flex-col justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-primary)]">
                    {file.mimeType.startsWith('image/') ? (
                      <ImageIcon className="h-5 w-5" />
                    ) : (
                      <FileText className="h-5 w-5" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{file.originalName}</p>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                      {formatBytes(file.sizeBytes)} · {file.owner.profile?.displayName || file.owner.email}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <Badge tone={file.visibility === 'PRIVATE' ? 'warning' : 'cyan'}>
                        {file.visibility}
                      </Badge>
                      {file.sha256 && (
                        <Badge tone="neutral">SHA {file.sha256.slice(0, 8)}</Badge>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-1.5 border-t border-[var(--border-subtle)] pt-3">
                  {canPreview && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handlePreview(file)}
                      leftIcon={<Eye className="h-3.5 w-3.5" />}
                    >
                      Preview
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => handleDownload(file)}
                    leftIcon={<Download className="h-3.5 w-3.5" />}
                  >
                    Download
                  </Button>
                  {canDelete && (
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => handleDelete(file)}
                      aria-label="Delete file"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={Boolean(previewItem)}
        onClose={() => {
          if (previewItem) URL.revokeObjectURL(previewItem.objectUrl);
          setPreviewItem(null);
        }}
        title={previewItem?.file.originalName}
        size="xl"
      >
        {previewItem && (
          <div className="space-y-4">
            {previewItem.file.mimeType.startsWith('image/') && (
              <img
                src={previewItem.objectUrl}
                alt={previewItem.file.originalName}
                className="max-h-[65vh] mx-auto rounded-xl object-contain"
              />
            )}
            {previewItem.file.mimeType === 'application/pdf' && (
              <iframe
                src={previewItem.objectUrl}
                title={previewItem.file.originalName}
                className="h-[65vh] w-full rounded-xl border border-[var(--border-subtle)]"
              />
            )}
            {previewItem.textContent !== undefined && (
              <pre className="max-h-[60vh] overflow-auto rounded-xl bg-[var(--bg-secondary)] p-4 font-mono text-xs">
                {previewItem.textContent}
              </pre>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
