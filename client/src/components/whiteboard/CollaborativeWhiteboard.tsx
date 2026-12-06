import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { jsPDF } from 'jspdf';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  PenTool,
  Eraser,
  Square,
  Circle,
  Minus,
  ArrowUpRight,
  Type,
  StickyNote,
  Hand,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  Trash2,
  Download,
  FileDown,
  Plus,
  ThumbsUp,
  Lock,
  Unlock,
  FileUp,
  FileText,
  Image as ImageIcon,
  Sparkles,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  MessageSquare,
  Maximize2,
  Minimize2,
  Move,
  Pin,
  Radio,
  X,
  Send,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../context/SocketContext';
import { apiFetchBlob, apiRequest, uploadFileWithProgress } from '../../services/api';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { Modal } from '../ui/Modal';
import { Input } from '../ui/Input';
import { useToast } from '../ui/Toast';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type WhiteboardTool =
  | 'pen'
  | 'laser'
  | 'eraser'
  | 'rect'
  | 'circle'
  | 'line'
  | 'arrow'
  | 'text'
  | 'sticky'
  | 'pan';

interface LaserPoint {
  x: number;
  y: number;
  t: number;
}

interface LaserStroke {
  id: string;
  coreColor: string;
  glowColor: string;
  strokeWidth: number;
  ttlMs: number;
  points: LaserPoint[];
}

const DEFAULT_LASER_TTL_MS = 5000;

function getLaserDualColors(selectedColor: string): { coreColor: string; glowColor: string } {
  const map: Record<string, { coreColor: string; glowColor: string }> = {
    '#111827': { coreColor: '#111827', glowColor: '#D9F45A' },
    '#dc2626': { coreColor: '#B91C1C', glowColor: '#FACC15' },
    '#1d4ed8': { coreColor: '#1E3A8A', glowColor: '#38BDF8' },
    '#15803d': { coreColor: '#14532D', glowColor: '#4ADE80' },
    '#6d28d9': { coreColor: '#4C1D95', glowColor: '#F472B6' },
    '#c2410c': { coreColor: '#9A3412', glowColor: '#FDE047' },
    '#d9f45a': { coreColor: '#14532D', glowColor: '#D9F45A' },
    '#f5f8f2': { coreColor: '#0F172A', glowColor: '#38BDF8' },
  };
  const key = selectedColor.trim().toLowerCase();
  return map[key] || { coreColor: selectedColor, glowColor: '#FACC15' };
}

export interface DiscussionNote {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  mode: 'brief' | 'detailed' | 'note';
  createdAt: string;
}

export interface EmbeddedFilePayload {
  fileId: string;
  fileName: string;
  mimeType: string;
  kind: 'image' | 'pdf' | 'document';
  x: number;
  y: number;
  width: number;
  height: number;
  currentPage: number;
  pagesCount: number;
  pages?: string[];
  extractedText?: string;
  briefExplanation?: string;
  detailedExplanation?: string;
  discussionNotes?: DiscussionNote[];
}

export interface BoardObj {
  id: string;
  type: 'stroke' | 'rect' | 'circle' | 'line' | 'arrow' | 'text' | 'sticky' | 'file' | 'bg';
  payloadJson: Record<string, unknown>;
  zIndex: number;
  votesCount: number;
  createdById: string;
}

export interface BoardSummary {
  id: string;
  title: string;
  ownerId: string;
  permissionMode: string;
  version: number;
  meetingId?: string | null;
  _count?: { objects: number };
}

interface WorkspaceFileItem {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

interface ExtractedResponse {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  kind: 'image' | 'pdf' | 'document';
  extractedText: string;
  pages: string[];
  pagesCount: number;
}

interface RemoteCursor {
  userId: string;
  displayName: string;
  x: number;
  y: number;
  color: string;
  lastSeen: number;
}

export interface CollaborativeWhiteboardProps {
  meetingId?: string;
  forceReadOnly?: boolean;
  compact?: boolean;
  onPresentToMeeting?: (boardId: string) => void;
}

const COLORS: Array<{ hex: string; label: string }> = [
  { hex: '#111827', label: 'Black Ink' },
  { hex: '#DC2626', label: 'Dark Red' },
  { hex: '#1D4ED8', label: 'Dark Blue' },
  { hex: '#15803D', label: 'Dark Green' },
  { hex: '#6D28D9', label: 'Dark Purple' },
  { hex: '#C2410C', label: 'Dark Orange' },
  { hex: '#D9F45A', label: 'Lime' },
  { hex: '#F5F8F2', label: 'White' },
];

const DEFAULT_BOARD_COLOR = '#092B1B';

const BOARD_COLORS: Array<{ hex: string; label: string }> = [
  { hex: '#092B1B', label: 'Forest Green Board' },
  { hex: '#FFFFFF', label: 'Classic White Board' },
  { hex: '#FAF6EB', label: 'Warm Paper Board' },
  { hex: '#0F172A', label: 'Midnight Navy Board' },
  { hex: '#111827', label: 'Charcoal Blackboard' },
  { hex: '#1E293B', label: 'Slate Board' },
];

function isLightHexColor(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return r * 0.299 + g * 0.587 + b * 0.114 > 155;
}

function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n');
  const lines: string[] = [];
  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = words[0] || '';
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i] || '';
      }
    }
    lines.push(current);
  }
  return lines;
}

export const CollaborativeWhiteboard: React.FC<CollaborativeWhiteboardProps> = ({
  meetingId,
  forceReadOnly = false,
  compact = false,
  onPresentToMeeting,
}) => {
  const { user } = useAuth();
  const { socket } = useSocket();
  const { pushToast } = useToast();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const annotCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [activeBoard, setActiveBoard] = useState<BoardSummary | null>(null);
  const [objects, setObjects] = useState<BoardObj[]>([]);
  const objectsRef = useRef<BoardObj[]>([]);
  objectsRef.current = objects;
  const [undoStack, setUndoStack] = useState<BoardObj[][]>([]);
  const [redoStack, setRedoStack] = useState<BoardObj[][]>([]);

  const [tool, setTool] = useState<WhiteboardTool>('pen');
  const [color, setColor] = useState('#DC2626');
  const [brushSize, setBrushSize] = useState(3);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [viewportSize, setViewportSize] = useState({ w: 900, h: 520 });
  const [cursors, setCursors] = useState<Record<string, RemoteCursor>>({});

  const [drawing, setDrawing] = useState(false);
  const [panning, setPanning] = useState(false);
  const panStartRef = useRef({ x: 0, y: 0 });
  const draftPointsRef = useRef<Array<{ x: number; y: number }>>([]);
  const shapeStartRef = useRef<{ x: number; y: number } | null>(null);
  const [previewShape, setPreviewShape] = useState<BoardObj | null>(null);
  const laserStrokesRef = useRef<LaserStroke[]>([]);
  const activeLaserRef = useRef<LaserStroke | null>(null);
  const [laserTick, setLaserTick] = useState(0);
  const [laserDurationSec, setLaserDurationSec] = useState<2 | 5>(5);

  // Dragging embedded files on the canvas
  const dragFileRef = useRef<{
    objId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);

  // Image & PDF raster caches
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const pdfDocCacheRef = useRef<Map<string, pdfjsLib.PDFDocumentProxy>>(new Map());
  const pdfPageCanvasCacheRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const loadingKeysRef = useRef<Set<string>>(new Set());
  const [mediaVersion, setMediaVersion] = useState(0);

  // Modals & Studio Panel
  const [createOpen, setCreateOpen] = useState(false);
  const [newBoardTitle, setNewBoardTitle] = useState('');
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [syncStatus, setSyncStatus] = useState<'synced' | 'syncing'>('synced');

  // Inline replacement for window.prompt for Text & Sticky Notes
  const [textModalPoint, setTextModalPoint] = useState<{ x: number; y: number } | null>(null);
  const [textInputDraft, setTextInputDraft] = useState('');
  const [stickyModalPoint, setStickyModalPoint] = useState<{ x: number; y: number } | null>(null);
  const [stickyInputDraft, setStickyInputDraft] = useState('');

  // File Insertion Modal
  const [insertFileOpen, setInsertFileOpen] = useState(false);
  const [workspaceFiles, setWorkspaceFiles] = useState<WorkspaceFileItem[]>([]);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [insertingFile, setInsertingFile] = useState(false);

  // Explanation & Discussion Drawer
  const [studioOpen, setStudioOpen] = useState(false);
  const [selectedFileObjId, setSelectedFileObjId] = useState<string | null>(null);
  const [studioTab, setStudioTab] = useState<'brief' | 'detailed' | 'discuss'>('brief');
  const [briefDraft, setBriefDraft] = useState('');
  const [detailedDraft, setDetailedDraft] = useState('');
  const [discussDraft, setDiscussDraft] = useState('');
  const [showRawText, setShowRawText] = useState(false);
  const [savingExplanation, setSavingExplanation] = useState(false);
  const [generatingAi, setGeneratingAi] = useState<'brief' | 'detailed' | null>(null);

  const isReadOnly =
    forceReadOnly ||
    (activeBoard?.permissionMode === 'VIEW_ONLY' &&
      activeBoard.ownerId !== user?.id &&
      user?.role !== 'PLATFORM_ADMIN');

  const fileObjects = useMemo(() => objects.filter((o) => o.type === 'file'), [objects]);
  const stickyNotes = useMemo(() => objects.filter((o) => o.type === 'sticky'), [objects]);
  const boardColor = useMemo(() => {
    const bgObj = [...objects].reverse().find((o) => o.type === 'bg');
    const c = bgObj?.payloadJson?.boardColor;
    return typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c) ? c : DEFAULT_BOARD_COLOR;
  }, [objects]);
  const isLightBoard = useMemo(() => isLightHexColor(boardColor), [boardColor]);

  const selectedFileObj = useMemo(() => {
    if (fileObjects.length === 0) return null;
    return fileObjects.find((f) => f.id === selectedFileObjId) || fileObjects[fileObjects.length - 1] || null;
  }, [fileObjects, selectedFileObjId]);

  const selectedFilePayload = selectedFileObj
    ? (selectedFileObj.payloadJson as unknown as EmbeddedFilePayload)
    : null;

  // Sync draft editors whenever selected file or its saved explanations change
  useEffect(() => {
    if (!selectedFilePayload) {
      setBriefDraft('');
      setDetailedDraft('');
      return;
    }
    setBriefDraft(selectedFilePayload.briefExplanation || '');
    setDetailedDraft(selectedFilePayload.detailedExplanation || '');
  }, [
    selectedFileObj?.id,
    selectedFilePayload?.briefExplanation,
    selectedFilePayload?.detailedExplanation,
  ]);

  const loadBoards = useCallback(async () => {
    if (meetingId) {
      const res = await apiRequest<{ board: BoardSummary & { objects: BoardObj[] } }>(
        `/whiteboards/meeting/${meetingId}`
      );
      setBoards([res.board]);
      setActiveBoard(res.board);
      setObjects(res.board.objects);
      setUndoStack([]);
      setRedoStack([]);
      return;
    }

    const res = await apiRequest<{ boards: BoardSummary[] }>('/whiteboards');
    setBoards(res.boards);
    setActiveBoard((prev) => prev ?? res.boards[0] ?? null);
  }, [meetingId]);

  useEffect(() => {
    loadBoards().catch((err) => {
      pushToast({
        type: 'error',
        title: 'Unable to load whiteboard',
        description: err instanceof Error ? err.message : undefined,
      });
    });
  }, [loadBoards, pushToast]);

  const loadBoardContent = useCallback(async (boardId: string) => {
    const res = await apiRequest<{ board: BoardSummary & { objects: BoardObj[] } }>(
      `/whiteboards/${boardId}`
    );
    setActiveBoard(res.board);
    setObjects(res.board.objects);
    setUndoStack([]);
    setRedoStack([]);
  }, []);

  useEffect(() => {
    if (!meetingId && activeBoard?.id) {
      loadBoardContent(activeBoard.id).catch(() => undefined);
    }
  }, [meetingId, activeBoard?.id, loadBoardContent]);

  // Socket.IO collaborative sync
  useEffect(() => {
    if (!socket || !activeBoard?.id) return;
    const boardId = activeBoard.id;
    socket.emit('whiteboard:join', boardId);

    const onCursor = (c: Omit<RemoteCursor, 'lastSeen'>) => {
      if (c.userId === user?.id) return;
      setCursors((prev) => ({
        ...prev,
        [c.userId]: { ...c, lastSeen: Date.now() },
      }));
    };

    const onOp = (op: {
      action: string;
      object?: BoardObj;
      objectId?: string;
      laserStroke?: LaserStroke;
    }) => {
      if (op.action === 'ADD' && op.object) {
        setObjects((prev) =>
          prev.some((o) => o.id === op.object!.id)
            ? prev.map((o) => (o.id === op.object!.id ? op.object! : o))
            : [...prev, op.object!]
        );
      } else if (op.action === 'UPDATE' && op.object) {
        setObjects((prev) =>
          prev.map((o) => (o.id === op.object!.id ? op.object! : o))
        );
      } else if (op.action === 'VOTE' && op.objectId) {
        setObjects((prev) =>
          prev.map((o) => (o.id === op.objectId ? { ...o, votesCount: o.votesCount + 1 } : o))
        );
      } else if (op.action === 'DELETE' && op.objectId) {
        setObjects((prev) => prev.filter((o) => o.id !== op.objectId));
      } else if (op.action === 'CLEAR_INK') {
        setObjects((prev) =>
          prev.filter((o) => o.type === 'file' || o.type === 'sticky' || o.type === 'bg')
        );
      } else if (op.action === 'CLEAR') {
        setObjects([]);
      } else if (op.action === 'LASER' && op.laserStroke) {
        const now = Date.now();
        const incoming = op.laserStroke;
        const maxT = incoming.points[incoming.points.length - 1]?.t ?? now;
        const normalized: LaserStroke = {
          ...incoming,
          points: incoming.points.map((pt) => ({
            ...pt,
            t: now - Math.max(0, maxT - pt.t),
          })),
        };
        laserStrokesRef.current = [
          ...laserStrokesRef.current.filter((s) => s.id !== normalized.id),
          normalized,
        ];
        setLaserTick((v) => v + 1);
      }
    };

    socket.on('whiteboard:cursor', onCursor);
    socket.on('whiteboard:op', onOp);

    const pruneTimer = window.setInterval(() => {
      const cutoff = Date.now() - 4000;
      setCursors((prev) => {
        const next: Record<string, RemoteCursor> = {};
        for (const [k, v] of Object.entries(prev)) {
          if (v.lastSeen > cutoff) next[k] = v;
        }
        return next;
      });
    }, 2000);

    return () => {
      socket.emit('whiteboard:leave', boardId);
      socket.off('whiteboard:cursor', onCursor);
      socket.off('whiteboard:op', onOp);
      window.clearInterval(pruneTimer);
    };
  }, [socket, activeBoard?.id, user?.id]);

  // Lazy-load authenticated Images & PDFs referenced by file objects
  useEffect(() => {
    for (const obj of fileObjects) {
      const fp = obj.payloadJson as unknown as EmbeddedFilePayload;
      if (!fp?.fileId) continue;

      if (fp.kind === 'image') {
        const imgKey = fp.fileId;
        if (!imageCacheRef.current.has(imgKey) && !loadingKeysRef.current.has(imgKey)) {
          loadingKeysRef.current.add(imgKey);
          apiFetchBlob(`/files/${fp.fileId}/download?inline=1`)
            .then((blob) => {
              const url = URL.createObjectURL(blob);
              const img = new Image();
              img.onload = () => {
                imageCacheRef.current.set(imgKey, img);
                loadingKeysRef.current.delete(imgKey);
                setMediaVersion((v) => v + 1);
              };
              img.onerror = () => {
                loadingKeysRef.current.delete(imgKey);
              };
              img.src = url;
            })
            .catch(() => {
              loadingKeysRef.current.delete(imgKey);
            });
        }
      } else if (fp.kind === 'pdf') {
        const pageNum = Math.max(1, Number(fp.currentPage || 1));
        const pageKey = `${fp.fileId}:${pageNum}`;
        if (pdfPageCanvasCacheRef.current.has(pageKey) || loadingKeysRef.current.has(pageKey)) {
          continue;
        }
        loadingKeysRef.current.add(pageKey);
        (async () => {
          try {
            let pdfDoc = pdfDocCacheRef.current.get(fp.fileId);
            if (!pdfDoc) {
              const blob = await apiFetchBlob(`/files/${fp.fileId}/download`);
              const data = new Uint8Array(await blob.arrayBuffer());
              pdfDoc = await pdfjsLib.getDocument({ data }).promise;
              pdfDocCacheRef.current.set(fp.fileId, pdfDoc);
            }
            const clamped = Math.min(Math.max(1, pageNum), pdfDoc.numPages);
            const page = await pdfDoc.getPage(clamped);
            const viewport = page.getViewport({ scale: 2.2 });
            const offscreen = document.createElement('canvas');
            offscreen.width = viewport.width;
            offscreen.height = viewport.height;
            const offCtx = offscreen.getContext('2d');
            if (offCtx) {
              offCtx.fillStyle = '#FFFFFF';
              offCtx.fillRect(0, 0, offscreen.width, offscreen.height);
              await page.render({ canvasContext: offCtx, viewport, canvas: offscreen }).promise;
              pdfPageCanvasCacheRef.current.set(pageKey, offscreen);
              setMediaVersion((v) => v + 1);
            }
          } catch {
            // Fallback to extracted text slide on canvas if PDF rendering fails
          } finally {
            loadingKeysRef.current.delete(pageKey);
          }
        })();
      }
    }
  }, [fileObjects]);

  // Track scrollable viewport dimensions cleanly
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const syncSize = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        const nextW = el.clientWidth;
        const nextH = el.clientHeight;
        setViewportSize((prev) =>
          prev.w === nextW && prev.h === nextH ? prev : { w: nextW, h: nextH }
        );
      }
    };
    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [studioOpen, compact]);

  // Helper to compute exact natural height for Fit-to-Width PDF/Image/Doc frames (eliminates blank sidebars)
  const getFileDimensions = useCallback(
    (fp: EmbeddedFilePayload) => {
      const w = Math.max(320, Number(fp.width || 720));
      const pad = 4;
      const headerH = 44;
      const contentW = Math.max(200, w - pad * 2);

      if (fp.kind === 'pdf') {
        const pageNum = Math.max(1, Number(fp.currentPage || 1));
        const pageCanvas = pdfPageCanvasCacheRef.current.get(`${fp.fileId}:${pageNum}`);
        if (pageCanvas && pageCanvas.width > 0) {
          const drawH = Math.round(contentW * (pageCanvas.height / pageCanvas.width));
          return { w, h: Math.max(Number(fp.height || 0), drawH + headerH + pad), pad, headerH };
        }
        return { w, h: Math.max(Number(fp.height || 0), Math.round(contentW * 1.38) + headerH + pad), pad, headerH };
      }

      if (fp.kind === 'image') {
        const img = imageCacheRef.current.get(fp.fileId);
        if (img && img.naturalWidth > 0) {
          const drawH = Math.round(contentW * (img.naturalHeight / img.naturalWidth));
          return { w, h: drawH + headerH + pad, pad, headerH };
        }
      }

      const fallbackH = Math.max(Number(fp.height || 460), 460);
      return { w, h: fallbackH, pad, headerH };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mediaVersion]
  );

  // Compute virtual scrollable stage bounds so zooming or tall PDFs always scroll cleanly without edge flicker
  const { stageW, stageH, stageWNum, stageHNum } = useMemo(() => {
    let maxRight = 0;
    let maxBottom = 0;
    for (const obj of objects) {
      const p = obj.payloadJson;
      if (obj.type === 'file') {
        const fp = p as unknown as EmbeddedFilePayload;
        const dims = getFileDimensions(fp);
        maxRight = Math.max(maxRight, Number(fp.x || 16) + dims.w + 24);
        maxBottom = Math.max(maxBottom, Number(fp.y || 12) + dims.h + 48);
      } else if (obj.type === 'sticky') {
        maxRight = Math.max(maxRight, Number(p.x || 60) + 250);
        maxBottom = Math.max(maxBottom, Number(p.y || 60) + 200);
      } else if (obj.type === 'rect') {
        maxRight = Math.max(maxRight, Number(p.x || 0) + Math.abs(Number(p.width || 0)) + 24);
        maxBottom = Math.max(maxBottom, Number(p.y || 0) + Math.abs(Number(p.height || 0)) + 24);
      }
    }
    const contentW = Math.round(maxRight * zoom + pan.x);
    const contentH = Math.round(maxBottom * zoom + pan.y);
    const expandedW =
      zoom > 1.01
        ? Math.max(contentW, Math.round(viewportSize.w * zoom))
        : contentW > viewportSize.w + 20
        ? contentW
        : 0;
    const expandedH =
      zoom > 1.01
        ? Math.max(contentH, Math.round(viewportSize.h * zoom))
        : contentH > viewportSize.h + 20
        ? contentH
        : 0;

    return {
      stageW: expandedW > 0 ? `${expandedW}px` : '100%',
      stageH: expandedH > 0 ? `${expandedH}px` : '100%',
      stageWNum: Math.max(viewportSize.w, expandedW),
      stageHNum: Math.max(viewportSize.h, expandedH),
    };
  }, [objects, zoom, pan, viewportSize, getFileDimensions]);

  // Synchronous Canvas Rendering (never reallocates canvas bitmap unless viewport size actually changes -> zero blinking)
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const vw = viewportSize.w;
    const vh = viewportSize.h;
    if (vw === 0 || vh === 0) return;

    // Size the canvas backing store to the full scrollable stage so scrolling uses the native compositor with zero blink
    const sw = Math.max(vw, stageWNum);
    const sh = Math.max(vh, stageHNum);
    const maxCanvasDim = 8192;
    const canvasDpr = Math.min(dpr, maxCanvasDim / Math.max(sw, sh, 1));
    const targetW = Math.max(1, Math.round(sw * canvasDpr));
    const targetH = Math.max(1, Math.round(sh * canvasDpr));
    const scaleX = targetW / sw;
    const scaleY = targetH / sh;

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);

    // Ensure matching offscreen annotation canvas so eraser removes ink without wiping files
    if (!annotCanvasRef.current) {
      annotCanvasRef.current = document.createElement('canvas');
    }
    const annotCanvas = annotCanvasRef.current;
    if (annotCanvas.width !== targetW || annotCanvas.height !== targetH) {
      annotCanvas.width = targetW;
      annotCanvas.height = targetH;
    }
    const annotCtx = annotCanvas.getContext('2d');
    if (!annotCtx) return;
    annotCtx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    annotCtx.clearRect(0, 0, sw, sh);

    // 1. Background + subtle dot grid
    ctx.fillStyle = boardColor;
    ctx.fillRect(0, 0, sw, sh);

    ctx.save();
    ctx.translate(pan.x, pan.y);
    ctx.scale(zoom, zoom);

    ctx.fillStyle = isLightBoard ? 'rgba(15, 23, 42, 0.14)' : 'rgba(156,168,192,0.12)';
    const gridMaxX = Math.max(2500, Math.ceil(stageWNum / zoom) + 200);
    const gridMaxY = Math.max(2200, Math.ceil(stageHNum / zoom) + 200);
    for (let gx = -600; gx < gridMaxX; gx += 36) {
      for (let gy = -400; gy < gridMaxY; gy += 36) {
        ctx.fillRect(gx, gy, 1.5, 1.5);
      }
    }

    const allItems = previewShape ? [...objects, previewShape] : objects;

    // 2. Render Inserted Files (Fit-to-Width Images, PDF Pages, Document Slides) underneath ink annotations
    for (const obj of allItems) {
      if (obj.type !== 'file') continue;
      const fp = obj.payloadJson as unknown as EmbeddedFilePayload;
      const x = Number(fp.x || 16);
      const y = Number(fp.y || 12);
      const { w, h, pad, headerH } = getFileDimensions(fp);
      const isSelected = selectedFileObj?.id === obj.id;

      // Frame backdrop tightly wrapped around content
      ctx.save();
      ctx.fillStyle = '#102E20';
      ctx.strokeStyle = isSelected ? '#D9F45A' : 'rgba(145, 203, 163, 0.35)';
      ctx.lineWidth = isSelected ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 14);
      ctx.fill();
      ctx.stroke();

      const contentX = x + pad;
      const contentY = y + headerH;
      const contentW = Math.max(40, w - pad * 2);
      const contentH = Math.max(40, h - headerH - pad);

      if (fp.kind === 'image') {
        const img = imageCacheRef.current.get(fp.fileId);
        if (img && img.naturalWidth > 0) {
          const drawW = contentW;
          const drawH = Math.round(contentW * (img.naturalHeight / img.naturalWidth));
          ctx.drawImage(img, contentX, contentY, drawW, Math.min(contentH, drawH));
        } else {
          ctx.fillStyle = '#91CBA3';
          ctx.font = '500 14px "Plus Jakarta Sans", sans-serif';
          ctx.fillText('Loading image...', contentX + 16, contentY + 34);
        }
      } else if (fp.kind === 'pdf') {
        const pageNum = Math.max(1, Number(fp.currentPage || 1));
        const pageCanvas = pdfPageCanvasCacheRef.current.get(`${fp.fileId}:${pageNum}`);
        if (pageCanvas) {
          const drawW = contentW;
          const drawH = Math.round(contentW * (pageCanvas.height / pageCanvas.width));
          ctx.drawImage(pageCanvas, contentX, contentY, drawW, drawH);
        } else {
          // Crisp fallback card while PDF page rasterizes
          ctx.fillStyle = '#F5F8F2';
          ctx.fillRect(contentX, contentY, contentW, contentH);
          ctx.fillStyle = '#092B1B';
          ctx.font = '600 14px "Plus Jakarta Sans", sans-serif';
          const fallbackText =
            (fp.pages && fp.pages[pageNum - 1]) ||
            fp.extractedText ||
            `Rendering PDF Page ${pageNum}...`;
          const lines = wrapTextLines(ctx, fallbackText, contentW - 28);
          let ly = contentY + 28;
          for (const line of lines) {
            if (ly > contentY + contentH - 14) break;
            ctx.fillText(line, contentX + 14, ly);
            ly += 20;
          }
        }
      } else {
        // Document Slide (.doc, .docx, .txt, .md, .csv)
        ctx.fillStyle = '#F5F8F2';
        ctx.beginPath();
        ctx.roundRect(contentX, contentY, contentW, contentH, 8);
        ctx.fill();

        const pageIdx = Math.max(0, Number(fp.currentPage || 1) - 1);
        const pageBody =
          (fp.pages && fp.pages[pageIdx]) ||
          fp.extractedText ||
          'Document attached for collaborative review.';
        ctx.fillStyle = '#092B1B';
        ctx.font = '500 14px "Plus Jakarta Sans", sans-serif';
        const lines = wrapTextLines(ctx, pageBody, contentW - 32);
        let ly = contentY + 28;
        for (const line of lines) {
          if (ly > contentY + contentH - 16) break;
          ctx.fillText(line, contentX + 16, ly);
          ly += 22;
        }
      }

      ctx.restore();
    }

    ctx.restore();

    // 3. Draw Strokes, Shapes & Labels into Offscreen Ink Buffer
    annotCtx.save();
    annotCtx.translate(pan.x, pan.y);
    annotCtx.scale(zoom, zoom);

    for (const obj of allItems) {
      if (obj.type === 'file' || obj.type === 'sticky' || obj.type === 'bg') continue;
      const p = obj.payloadJson;
      annotCtx.globalCompositeOperation = 'source-over';
      annotCtx.strokeStyle = (p.color as string) || '#D9F45A';
      annotCtx.fillStyle = (p.color as string) || '#D9F45A';
      annotCtx.lineWidth = Number(p.strokeWidth || 3);
      annotCtx.lineCap = 'round';
      annotCtx.lineJoin = 'round';

      if (obj.type === 'stroke') {
        const pts = (p.points as Array<{ x: number; y: number }>) || [];
        const firstPt = pts[0];
        if (!firstPt || pts.length < 2) continue;
        if (p.eraser) {
          annotCtx.globalCompositeOperation = 'destination-out';
        }
        annotCtx.beginPath();
        annotCtx.moveTo(firstPt.x, firstPt.y);
        for (let i = 1; i < pts.length; i++) {
          const pt = pts[i];
          if (pt) annotCtx.lineTo(pt.x, pt.y);
        }
        annotCtx.stroke();
      } else if (obj.type === 'rect') {
        annotCtx.strokeRect(
          Number(p.x || 0),
          Number(p.y || 0),
          Number(p.width || 0),
          Number(p.height || 0)
        );
      } else if (obj.type === 'circle') {
        const cx = Number(p.cx || 0);
        const cy = Number(p.cy || 0);
        const r = Number(p.r || 10);
        annotCtx.beginPath();
        annotCtx.arc(cx, cy, r, 0, Math.PI * 2);
        annotCtx.stroke();
      } else if (obj.type === 'line' || obj.type === 'arrow') {
        const x1 = Number(p.x1 || 0);
        const y1 = Number(p.y1 || 0);
        const x2 = Number(p.x2 || 0);
        const y2 = Number(p.y2 || 0);
        annotCtx.beginPath();
        annotCtx.moveTo(x1, y1);
        annotCtx.lineTo(x2, y2);
        annotCtx.stroke();
        if (obj.type === 'arrow') {
          const angle = Math.atan2(y2 - y1, x2 - x1);
          const head = 12;
          annotCtx.beginPath();
          annotCtx.moveTo(x2, y2);
          annotCtx.lineTo(
            x2 - head * Math.cos(angle - Math.PI / 6),
            y2 - head * Math.sin(angle - Math.PI / 6)
          );
          annotCtx.moveTo(x2, y2);
          annotCtx.lineTo(
            x2 - head * Math.cos(angle + Math.PI / 6),
            y2 - head * Math.sin(angle + Math.PI / 6)
          );
          annotCtx.stroke();
        }
      } else if (obj.type === 'text') {
        annotCtx.font = '600 16px "Plus Jakarta Sans", sans-serif';
        annotCtx.fillText(String(p.text || ''), Number(p.x || 0), Number(p.y || 0));
      }
    }

    annotCtx.restore();

    // 4. Composite ink buffer onto primary canvas (keeps inserted files crisp below ink)
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(annotCanvas, 0, 0);
    ctx.restore();

    // 5. Render dual-color glowing vanishing Laser Pen strokes (2s or 5s) on top
    const now = Date.now();
    laserStrokesRef.current = laserStrokesRef.current
      .map((s) => {
        const ttl = s.ttlMs || DEFAULT_LASER_TTL_MS;
        return {
          ...s,
          points: s.points.filter((pt) => now - pt.t < ttl),
        };
      })
      .filter((s) => s.points.length >= 2);

    const activeLaser = activeLaserRef.current;
    const allLasers = activeLaser
      ? [
          ...laserStrokesRef.current,
          {
            ...activeLaser,
            points: activeLaser.points.filter(
              (pt) => now - pt.t < (activeLaser.ttlMs || DEFAULT_LASER_TTL_MS)
            ),
          },
        ]
      : laserStrokesRef.current;

    if (allLasers.length > 0) {
      ctx.save();
      ctx.translate(pan.x, pan.y);
      ctx.scale(zoom, zoom);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      for (const ls of allLasers) {
        if (ls.points.length < 2) continue;
        const ttl = ls.ttlMs || DEFAULT_LASER_TTL_MS;
        const fadeStart = Math.round(ttl * 0.65);

        // Pass 1: Bold secondary outer glow aura (textured halo)
        for (let i = 1; i < ls.points.length; i++) {
          const p0 = ls.points[i - 1]!;
          const p1 = ls.points[i]!;
          const age = now - p1.t;
          const alpha =
            age < fadeStart ? 1 : Math.max(0, 1 - (age - fadeStart) / (ttl - fadeStart));
          if (alpha <= 0) continue;

          ctx.globalAlpha = alpha * 0.82;
          ctx.strokeStyle = ls.glowColor;
          ctx.shadowColor = ls.glowColor;
          ctx.shadowBlur = 16;
          ctx.lineWidth = Math.max(10, ls.strokeWidth * 3.4);
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        }
        // Pass 2: Rich dark inner core stroke
        ctx.shadowBlur = 0;
        for (let i = 1; i < ls.points.length; i++) {
          const p0 = ls.points[i - 1]!;
          const p1 = ls.points[i]!;
          const age = now - p1.t;
          const alpha =
            age < fadeStart ? 1 : Math.max(0, 1 - (age - fadeStart) / (ttl - fadeStart));
          if (alpha <= 0) continue;

          ctx.globalAlpha = alpha;
          ctx.strokeStyle = ls.coreColor;
          ctx.lineWidth = Math.max(3.5, ls.strokeWidth * 1.15);
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }, [objects, previewShape, zoom, pan, viewportSize, stageWNum, stageHNum, mediaVersion, selectedFileObj?.id, getFileDimensions, laserTick, boardColor, isLightBoard]);

  // Smooth ~30fps animation driver ONLY while 5-second laser strokes are fading
  useEffect(() => {
    if (laserStrokesRef.current.length === 0 && !activeLaserRef.current) return;
    let timer = 0;
    const raf = window.requestAnimationFrame(() => {
      timer = window.setTimeout(() => setLaserTick((v) => v + 1), 32);
    });
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [laserTick]);

  const toCanvasCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left - pan.x) / zoom,
      y: (e.clientY - rect.top - pan.y) / zoom,
    };
  };

  const persistObject = async (obj: BoardObj) => {
    if (!activeBoard) return;
    setSyncStatus('syncing');
    setUndoStack((prev) => [...prev.slice(-19), objects]);
    setRedoStack([]);
    setObjects((prev) => [...prev, obj]);
    socket?.emit('whiteboard:op', {
      boardId: activeBoard.id,
      op: { action: 'ADD', object: obj },
    });
    try {
      await apiRequest(`/whiteboards/${activeBoard.id}/objects`, {
        method: 'POST',
        body: JSON.stringify({
          id: obj.id,
          type: obj.type,
          payload: obj.payloadJson,
          zIndex: obj.zIndex,
        }),
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Sync failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSyncStatus('synced');
    }
  };

  const updateObjectPayload = async (
    obj: BoardObj,
    partialPayload: Record<string, unknown>,
    persistToServer = true
  ) => {
    if (!activeBoard) return;
    const updated: BoardObj = {
      ...obj,
      payloadJson: { ...obj.payloadJson, ...partialPayload },
    };
    setObjects((prev) => prev.map((o) => (o.id === obj.id ? updated : o)));
    socket?.emit('whiteboard:op', {
      boardId: activeBoard.id,
      op: { action: 'UPDATE', object: updated },
    });

    if (!persistToServer) return;
    setSyncStatus('syncing');
    try {
      await apiRequest(`/whiteboards/${activeBoard.id}/objects/${obj.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ payload: partialPayload }),
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Update failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSyncStatus('synced');
    }
  };

  const handleDeleteObject = async (objId: string) => {
    if (!activeBoard || isReadOnly) return;
    setObjects((prev) => prev.filter((o) => o.id !== objId));
    socket?.emit('whiteboard:op', {
      boardId: activeBoard.id,
      op: { action: 'DELETE', objectId: objId },
    });
    await apiRequest(`/whiteboards/${activeBoard.id}/objects/${objId}`, {
      method: 'DELETE',
    }).catch(() => undefined);
    if (selectedFileObjId === objId) {
      setSelectedFileObjId(null);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activeBoard) return;
    const pt = toCanvasCoords(e);

    if (tool === 'pan') {
      setPanning(true);
      panStartRef.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
      return;
    }

    if (isReadOnly) {
      pushToast({ type: 'warning', title: 'Board is in View-Only mode' });
      return;
    }

    if (tool === 'text') {
      setTextInputDraft('');
      setTextModalPoint(pt);
      return;
    }

    if (tool === 'sticky') {
      setStickyInputDraft('');
      setStickyModalPoint(pt);
      return;
    }

    setDrawing(true);
    if (tool === 'laser') {
      const pair = getLaserDualColors(color);
      activeLaserRef.current = {
        id: `laser-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        coreColor: pair.coreColor,
        glowColor: pair.glowColor,
        strokeWidth: Math.max(4, brushSize),
        ttlMs: laserDurationSec * 1000,
        points: [{ x: pt.x, y: pt.y, t: Date.now() }],
      };
      setLaserTick((v) => v + 1);
    } else if (tool === 'pen' || tool === 'eraser') {
      draftPointsRef.current = [pt];
    } else {
      shapeStartRef.current = pt;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragFileRef.current) {
      const drag = dragFileRef.current;
      const dx = (e.clientX - drag.startClientX) / zoom;
      const dy = (e.clientY - drag.startClientY) / zoom;
      setObjects((prev) =>
        prev.map((o) =>
          o.id === drag.objId
            ? { ...o, payloadJson: { ...o.payloadJson, x: drag.origX + dx, y: drag.origY + dy } }
            : o
        )
      );
      return;
    }

    const pt = toCanvasCoords(e);
    if (activeBoard && socket) {
      socket.emit('whiteboard:cursor', {
        boardId: activeBoard.id,
        x: pt.x,
        y: pt.y,
        color,
      });
    }

    if (panning) {
      setPan({ x: e.clientX - panStartRef.current.x, y: e.clientY - panStartRef.current.y });
      return;
    }

    if (!drawing) return;

    if (tool === 'laser' && activeLaserRef.current) {
      activeLaserRef.current.points.push({ x: pt.x, y: pt.y, t: Date.now() });
      if (activeBoard && socket && activeLaserRef.current.points.length % 4 === 0) {
        socket.emit('whiteboard:op', {
          boardId: activeBoard.id,
          op: { action: 'LASER', laserStroke: activeLaserRef.current },
        });
      }
      setLaserTick((v) => v + 1);
    } else if (tool === 'pen' || tool === 'eraser') {
      draftPointsRef.current.push(pt);
      setPreviewShape({
        id: 'preview',
        type: 'stroke',
        payloadJson: {
          points: [...draftPointsRef.current],
          color,
          strokeWidth: tool === 'eraser' ? Math.max(26, brushSize * 9) : brushSize,
          eraser: tool === 'eraser',
        },
        zIndex: 999,
        votesCount: 0,
        createdById: user?.id || '',
      });
    } else if (shapeStartRef.current) {
      const s = shapeStartRef.current;
      let payload: Record<string, unknown> = { color, strokeWidth: brushSize };
      if (tool === 'rect') {
        payload = { ...payload, x: s.x, y: s.y, width: pt.x - s.x, height: pt.y - s.y };
      } else if (tool === 'circle') {
        payload = {
          ...payload,
          cx: s.x,
          cy: s.y,
          r: Math.hypot(pt.x - s.x, pt.y - s.y),
        };
      } else {
        payload = { ...payload, x1: s.x, y1: s.y, x2: pt.x, y2: pt.y };
      }
      setPreviewShape({
        id: 'preview',
        type: tool as BoardObj['type'],
        payloadJson: payload,
        zIndex: 999,
        votesCount: 0,
        createdById: user?.id || '',
      });
    }
  };

  const finishDragOrDraw = () => {
    if (dragFileRef.current) {
      const drag = dragFileRef.current;
      dragFileRef.current = null;
      const movedObj = objects.find((o) => o.id === drag.objId);
      if (movedObj) {
        updateObjectPayload(
          movedObj,
          { x: movedObj.payloadJson.x, y: movedObj.payloadJson.y },
          true
        );
      }
      return;
    }

    if (panning) {
      setPanning(false);
      return;
    }
    if (!drawing) return;
    setDrawing(false);

    if (tool === 'laser' && activeLaserRef.current) {
      const committed = activeLaserRef.current;
      activeLaserRef.current = null;
      if (committed.points.length >= 2) {
        laserStrokesRef.current = [...laserStrokesRef.current, committed];
        if (activeBoard && socket) {
          socket.emit('whiteboard:op', {
            boardId: activeBoard.id,
            op: { action: 'LASER', laserStroke: committed },
          });
        }
      }
      setLaserTick((v) => v + 1);
      return;
    }

    if (previewShape) {
      const finalized: BoardObj = {
        ...previewShape,
        id: `obj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        zIndex: objects.length + 1,
      };
      setPreviewShape(null);
      draftPointsRef.current = [];
      shapeStartRef.current = null;
      persistObject(finalized);
    }
  };

  // Global pointer listeners during file drag so dragging doesn't drop if pointer leaves header strip
  useEffect(() => {
    const onWinMove = (ev: PointerEvent) => {
      if (!dragFileRef.current) return;
      const drag = dragFileRef.current;
      const dx = (ev.clientX - drag.startClientX) / zoom;
      const dy = (ev.clientY - drag.startClientY) / zoom;
      setObjects((prev) =>
        prev.map((o) =>
          o.id === drag.objId
            ? { ...o, payloadJson: { ...o.payloadJson, x: drag.origX + dx, y: drag.origY + dy } }
            : o
        )
      );
    };
    const onWinUp = () => {
      if (!dragFileRef.current) return;
      const drag = dragFileRef.current;
      dragFileRef.current = null;
      const movedObj = objectsRef.current.find((o) => o.id === drag.objId);
      if (movedObj && activeBoard) {
        socket?.emit('whiteboard:op', {
          boardId: activeBoard.id,
          op: { action: 'UPDATE', object: movedObj },
        });
        apiRequest(`/whiteboards/${activeBoard.id}/objects/${movedObj.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            payload: { x: movedObj.payloadJson.x, y: movedObj.payloadJson.y },
          }),
        }).catch(() => undefined);
      }
    };
    window.addEventListener('pointermove', onWinMove);
    window.addEventListener('pointerup', onWinUp);
    return () => {
      window.removeEventListener('pointermove', onWinMove);
      window.removeEventListener('pointerup', onWinUp);
    };
  }, [zoom, activeBoard, socket]);

  const handleSubmitTextLabel = (e: React.FormEvent) => {
    e.preventDefault();
    if (!textModalPoint || !textInputDraft.trim()) return;
    persistObject({
      id: `obj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: 'text',
      payloadJson: { x: textModalPoint.x, y: textModalPoint.y, text: textInputDraft.trim(), color },
      zIndex: objects.length + 1,
      votesCount: 0,
      createdById: user?.id || '',
    });
    setTextModalPoint(null);
    setTextInputDraft('');
  };

  const handleSubmitSticky = (e: React.FormEvent) => {
    e.preventDefault();
    if (!stickyModalPoint || !stickyInputDraft.trim()) return;
    persistObject({
      id: `obj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: 'sticky',
      payloadJson: {
        x: stickyModalPoint.x,
        y: stickyModalPoint.y,
        width: 220,
        height: 140,
        color,
        text: stickyInputDraft.trim(),
      },
      zIndex: objects.length + 1,
      votesCount: 0,
      createdById: user?.id || '',
    });
    setStickyModalPoint(null);
    setStickyInputDraft('');
  };

  const openInsertModal = async () => {
    if (isReadOnly) {
      pushToast({ type: 'warning', title: 'Board is in View-Only mode' });
      return;
    }
    setInsertFileOpen(true);
    try {
      const res = await apiRequest<{ files: WorkspaceFileItem[] }>('/files');
      setWorkspaceFiles(
        res.files.filter((f) =>
          /\.(png|jpe?g|webp|gif|pdf|doc|docx|txt|md|csv|json)$/i.test(f.originalName)
        )
      );
    } catch {
      // Ignore workspace file list error
    }
  };

  const ensureActiveBoard = async (fallbackTitle?: string): Promise<BoardSummary | null> => {
    if (activeBoard) return activeBoard;
    const res = await apiRequest<{ board: BoardSummary }>('/whiteboards', {
      method: 'POST',
      body: JSON.stringify({
        title: (fallbackTitle || 'Collaborative Whiteboard').slice(0, 80),
        meetingId: meetingId || null,
      }),
    });
    setBoards((prev) => [res.board, ...prev]);
    setActiveBoard(res.board);
    return res.board;
  };

  const placeExtractedFileOnCanvas = async (
    extracted: ExtractedResponse,
    targetBoard: BoardSummary
  ) => {
    const rect = scrollContainerRef.current?.getBoundingClientRect();
    const availW = Math.max(660, Math.round((rect?.width || viewportSize.w || 900) - 36));
    const width = extracted.kind === 'image' ? Math.min(availW, 860) : availW;
    const height =
      extracted.kind === 'pdf'
        ? Math.round(width * 1.38) + 44
        : extracted.kind === 'image'
        ? Math.round(width * 0.65) + 44
        : Math.max(460, Math.round((rect?.height || 520) * 0.92));
    const offset = (fileObjects.length % 4) * 20;

    const obj: BoardObj = {
      id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: 'file',
      payloadJson: {
        fileId: extracted.id,
        fileName: extracted.originalName,
        mimeType: extracted.mimeType,
        kind: extracted.kind,
        x: Math.round(((scrollContainerRef.current?.scrollLeft ?? 0) - pan.x + 14) / zoom + offset),
        y: Math.round(((scrollContainerRef.current?.scrollTop ?? 0) - pan.y + 12) / zoom + offset),
        width,
        height,
        currentPage: 1,
        pagesCount: extracted.pagesCount || 1,
        pages: extracted.pages || [],
        extractedText: extracted.extractedText || '',
        briefExplanation: '',
        detailedExplanation: '',
        discussionNotes: [],
      } as unknown as Record<string, unknown>,
      zIndex: fileObjects.length + 1,
      votesCount: 0,
      createdById: user?.id || '',
    };

    setSyncStatus('syncing');
    setObjects((prev) => [...prev, obj]);
    socket?.emit('whiteboard:op', {
      boardId: targetBoard.id,
      op: { action: 'ADD', object: obj },
    });
    await apiRequest(`/whiteboards/${targetBoard.id}/objects`, {
      method: 'POST',
      body: JSON.stringify({
        id: obj.id,
        type: obj.type,
        payload: obj.payloadJson,
        zIndex: obj.zIndex,
      }),
    });
    setSyncStatus('synced');

    setSelectedFileObjId(obj.id);
    if (!compact) {
      setStudioOpen(true);
      setStudioTab('brief');
    }
    setInsertFileOpen(false);
    pushToast({
      type: 'success',
      title: 'Inserted onto whiteboard',
      description: `${extracted.originalName} is now displayed across the board.`,
    });
  };

  const handleUploadAndInsert = async (file: File) => {
    setInsertingFile(true);
    setUploadProgress(0);
    try {
      const board = await ensureActiveBoard(file.name.replace(/\.[^.]+$/, '') || 'Shared Whiteboard');
      if (!board) return;

      const fd = new FormData();
      fd.append('file', file);
      fd.append('visibility', meetingId ? 'MEETING' : 'TEAM');
      if (meetingId) fd.append('meetingId', meetingId);
      fd.append('folderName', 'Whiteboard');

      const uploaded = await uploadFileWithProgress<{ file: WorkspaceFileItem }>(
        '/files/upload',
        fd,
        (loaded, total) => setUploadProgress(Math.round((loaded / total) * 100))
      );
      const extracted = await apiRequest<ExtractedResponse>(`/files/${uploaded.file.id}/extract`);
      await placeExtractedFileOnCanvas(extracted, board);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Unable to insert file',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setInsertingFile(false);
      setUploadProgress(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleInsertExistingFile = async (fileId: string) => {
    setInsertingFile(true);
    try {
      const board = await ensureActiveBoard('Shared Document Review');
      if (!board) return;
      const extracted = await apiRequest<ExtractedResponse>(`/files/${fileId}/extract`);
      await placeExtractedFileOnCanvas(extracted, board);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Unable to open file',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setInsertingFile(false);
    }
  };

  const handleSaveExplanation = async (mode: 'brief' | 'detailed') => {
    if (!selectedFileObj || isReadOnly) return;
    setSavingExplanation(true);
    try {
      await updateObjectPayload(
        selectedFileObj,
        mode === 'brief'
          ? { briefExplanation: briefDraft }
          : { detailedExplanation: detailedDraft },
        true
      );
      pushToast({
        type: 'success',
        title: mode === 'brief' ? 'Brief explanation saved' : 'Detailed explanation saved',
        description: 'Synced across all board participants.',
      });
    } finally {
      setSavingExplanation(false);
    }
  };

  const handleGenerateAiExplanation = async (mode: 'brief' | 'detailed') => {
    if (!selectedFileObj || !selectedFilePayload) return;
    setGeneratingAi(mode);
    try {
      const notesContext = [
        briefDraft && mode === 'detailed' ? `Current Brief:\n${briefDraft}` : '',
        selectedFilePayload.discussionNotes?.length
          ? `Discussion Notes:\n${selectedFilePayload.discussionNotes
              .map((n) => `${n.authorName}: ${n.text}`)
              .join('\n')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const res = await apiRequest<{ explanation: string; provider?: string }>('/ai/explain', {
        method: 'POST',
        body: JSON.stringify({
          fileId: selectedFilePayload.fileId,
          title: selectedFilePayload.fileName,
          content: selectedFilePayload.extractedText || undefined,
          contextNotes: notesContext || undefined,
          mode,
        }),
      });

      if (mode === 'brief') {
        setBriefDraft(res.explanation);
      } else {
        setDetailedDraft(res.explanation);
      }

      if (!isReadOnly) {
        await updateObjectPayload(
          selectedFileObj,
          mode === 'brief'
            ? { briefExplanation: res.explanation }
            : { detailedExplanation: res.explanation },
          true
        );
      }

      pushToast({
        type: 'success',
        title: mode === 'brief' ? 'AI Brief generated' : 'AI Detailed explanation generated',
        description: res.provider ? `Powered by ${res.provider}` : undefined,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'AI explanation error',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setGeneratingAi(null);
    }
  };

  const handlePinAsSticky = async (text: string, labelPrefix: string) => {
    if (!text.trim() || !selectedFilePayload || isReadOnly) return;
    const snippet = text.trim().slice(0, 320);
    await persistObject({
      id: `obj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: 'sticky',
      payloadJson: {
        x: selectedFilePayload.x + selectedFilePayload.width + 24,
        y: selectedFilePayload.y + (stickyNotes.length % 4) * 45,
        width: 240,
        height: 160,
        color: '#D9F45A',
        text: `${labelPrefix}: ${snippet}`,
      },
      zIndex: objects.length + 1,
      votesCount: 0,
      createdById: user?.id || '',
    });
    pushToast({ type: 'success', title: 'Pinned to canvas as Sticky Note' });
  };

  const handleAddDiscussionNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFileObj || !selectedFilePayload || !discussDraft.trim() || isReadOnly) return;
    const nextNote: DiscussionNote = {
      id: `note-${Date.now()}`,
      authorId: user?.id || '',
      authorName: user?.profile?.displayName || user?.email || 'Member',
      text: discussDraft.trim(),
      mode: 'note',
      createdAt: new Date().toISOString(),
    };
    const nextNotes = [...(selectedFilePayload.discussionNotes || []), nextNote];
    setDiscussDraft('');
    await updateObjectPayload(selectedFileObj, { discussionNotes: nextNotes }, true);
  };

  const handleBoardColorChange = async (nextHex: string) => {
    if (!activeBoard || isReadOnly) return;
    const bgObj: BoardObj = {
      id: `bg-${activeBoard.id}`,
      type: 'bg',
      payloadJson: { boardColor: nextHex },
      zIndex: 0,
      votesCount: 0,
      createdById: user?.id || '',
    };
    setObjects((prev) =>
      prev.some((o) => o.id === bgObj.id || o.type === 'bg')
        ? prev.map((o) => (o.id === bgObj.id || o.type === 'bg' ? bgObj : o))
        : [bgObj, ...prev]
    );
    socket?.emit('whiteboard:op', {
      boardId: activeBoard.id,
      op: { action: 'ADD', object: bgObj },
    });
    try {
      await apiRequest(`/whiteboards/${activeBoard.id}/objects`, {
        method: 'POST',
        body: JSON.stringify({
          id: bgObj.id,
          type: 'bg',
          payload: bgObj.payloadJson,
          zIndex: 0,
        }),
      });
    } catch {
      // Keep optimistic background color locally if offline
    }
  };

  const handleUndo = () => {
    const prev = undoStack[undoStack.length - 1];
    if (!prev) return;
    const currentBg = objects.find((o) => o.type === 'bg');
    const prevWithoutBg = prev.filter((o) => o.type !== 'bg');
    setRedoStack((r) => [...r, objects]);
    setUndoStack((u) => u.slice(0, -1));
    setObjects(currentBg ? [currentBg, ...prevWithoutBg] : prevWithoutBg);
  };

  const handleRedo = () => {
    const next = redoStack[redoStack.length - 1];
    if (!next) return;
    const currentBg = objects.find((o) => o.type === 'bg');
    const nextWithoutBg = next.filter((o) => o.type !== 'bg');
    setUndoStack((u) => [...u, objects]);
    setRedoStack((r) => r.slice(0, -1));
    setObjects(currentBg ? [currentBg, ...nextWithoutBg] : nextWithoutBg);
  };

  const handleVote = async (objId: string) => {
    if (!activeBoard) return;
    setObjects((prev) =>
      prev.map((o) => (o.id === objId ? { ...o, votesCount: o.votesCount + 1 } : o))
    );
    socket?.emit('whiteboard:op', {
      boardId: activeBoard.id,
      op: { action: 'VOTE', objectId: objId },
    });
    await apiRequest(`/whiteboards/${activeBoard.id}/objects/${objId}/vote`, {
      method: 'POST',
    }).catch(() => undefined);
  };

  const handleEraseAllInk = async () => {
    if (!activeBoard || isReadOnly) return;
    setUndoStack((prev) => [...prev.slice(-19), objects]);
    setRedoStack([]);
    setObjects((prev) =>
      prev.filter((o) => o.type === 'file' || o.type === 'sticky' || o.type === 'bg')
    );
    socket?.emit('whiteboard:op', { boardId: activeBoard.id, op: { action: 'CLEAR_INK' } });
    await apiRequest(`/whiteboards/${activeBoard.id}/clear`, {
      method: 'POST',
      body: JSON.stringify({ scope: 'ink' }),
    }).catch(() => undefined);
    pushToast({
      type: 'info',
      title: 'All drawings erased',
      description: 'Inserted files and sticky notes were kept intact.',
    });
  };

  const handleClearConfirmed = async () => {
    if (!activeBoard) return;
    await apiRequest(`/whiteboards/${activeBoard.id}/clear`, {
      method: 'POST',
      body: JSON.stringify({ scope: 'all' }),
    });
    setObjects([]);
    setSelectedFileObjId(null);
    socket?.emit('whiteboard:op', { boardId: activeBoard.id, op: { action: 'CLEAR' } });
    setClearConfirmOpen(false);
  };

  const exportPng = () => {
    if (!canvasRef.current) return;
    const link = document.createElement('a');
    link.download = `${activeBoard?.title || 'nexora-board'}.png`;
    link.href = canvasRef.current.toDataURL('image/png');
    link.click();
  };

  const exportPdf = () => {
    if (!canvasRef.current) return;
    const imgData = canvasRef.current.toDataURL('image/png');
    const pdf = new jsPDF({ orientation: 'landscape', unit: 'px', format: [1200, 720] });
    pdf.addImage(imgData, 'PNG', 0, 0, 1200, 720);
    pdf.save(`${activeBoard?.title || 'nexora-board'}.pdf`);
  };

  const createBoard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBoardTitle.trim()) return;
    const res = await apiRequest<{ board: BoardSummary }>('/whiteboards', {
      method: 'POST',
      body: JSON.stringify({
        title: newBoardTitle.trim(),
        meetingId: meetingId || null,
      }),
    });
    setNewBoardTitle('');
    setCreateOpen(false);
    await loadBoards();
    setActiveBoard(res.board);
  };

  const togglePermissionMode = async () => {
    if (!activeBoard) return;
    const nextMode = activeBoard.permissionMode === 'EDIT_ALL' ? 'VIEW_ONLY' : 'EDIT_ALL';
    const res = await apiRequest<{ board: BoardSummary }>(`/whiteboards/${activeBoard.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ permissionMode: nextMode }),
    });
    setActiveBoard(res.board);
  };

  const toolButtons: Array<{
    id: WhiteboardTool;
    icon: React.ComponentType<{ className?: string }>;
    label: string;
  }> = [
    { id: 'pen', icon: PenTool, label: 'Pen' },
    { id: 'laser', icon: Sparkles, label: 'Dual Glow' },
    { id: 'eraser', icon: Eraser, label: 'Eraser' },
    { id: 'rect', icon: Square, label: 'Rectangle' },
    { id: 'circle', icon: Circle, label: 'Circle' },
    { id: 'line', icon: Minus, label: 'Line' },
    { id: 'arrow', icon: ArrowUpRight, label: 'Arrow' },
    { id: 'text', icon: Type, label: 'Text' },
    { id: 'sticky', icon: StickyNote, label: 'Sticky Note' },
    { id: 'pan', icon: Hand, label: 'Pan' },
  ];

  return (
    <div
      className={`flex flex-col ${
        compact ? 'h-full gap-1.5' : 'mx-auto h-[calc(100vh-7.5rem)] max-w-7xl gap-2.5'
      }`}
    >
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {!meetingId ? (
            <select
              value={activeBoard?.id || ''}
              onChange={(e) => {
                const found = boards.find((b) => b.id === e.target.value);
                if (found) setActiveBoard(found);
              }}
              className="h-8 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-2.5 text-xs font-semibold"
            >
              {boards.length === 0 && <option value="">No whiteboards yet</option>}
              {boards.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title}
                </option>
              ))}
            </select>
          ) : (
            <div className="flex items-center gap-1.5 rounded-lg border border-[#D9F45A]/25 bg-[#10452C]/70 px-2 py-0.5">
              <Radio className="h-3 w-3 text-[#D9F45A]" />
              <span className="max-w-[180px] truncate text-xs font-semibold text-[#F5F8F2]">
                {activeBoard?.title || 'Meeting Board'}
              </span>
            </div>
          )}

          <Badge tone={syncStatus === 'synced' ? 'success' : 'warning'} dot className="px-2 py-0.5 text-[11px]">
            {syncStatus === 'synced' ? 'Synced' : 'Syncing'}
          </Badge>
          {activeBoard && !compact && (
            <Badge tone={isReadOnly ? 'warning' : 'cyan'} className="px-2 py-0.5 text-[11px]">
              {isReadOnly ? 'View Only' : 'Team Edit'}
            </Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <Button
            size="sm"
            variant="primary"
            onClick={openInsertModal}
            disabled={isReadOnly}
            className={compact ? 'h-7 px-2 text-xs' : ''}
            leftIcon={<FileUp className="h-3 w-3" />}
          >
            {compact ? 'Insert File' : 'Insert File / PDF / Image'}
          </Button>
          <Button
            size="sm"
            variant={studioOpen ? 'primary' : 'secondary'}
            onClick={() => setStudioOpen((v) => !v)}
            className={compact ? 'h-7 px-2 text-xs' : ''}
            leftIcon={<BookOpen className="h-3 w-3" />}
          >
            {compact ? 'Explain' : 'Explain & Discuss'}{' '}
            {fileObjects.length > 0 ? `(${fileObjects.length})` : ''}
          </Button>
          {meetingId && onPresentToMeeting && activeBoard && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onPresentToMeeting(activeBoard.id)}
              className={compact ? 'h-7 px-2 text-xs' : ''}
              leftIcon={<Radio className="h-3 w-3" />}
            >
              {compact ? 'Present' : 'Present to Team'}
            </Button>
          )}
          {!meetingId && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setCreateOpen(true)}
              leftIcon={<Plus className="h-3.5 w-3.5" />}
            >
              New Board
            </Button>
          )}
          {(activeBoard?.ownerId === user?.id || user?.role === 'PLATFORM_ADMIN') && !forceReadOnly && (
            <Button
              size="sm"
              variant="secondary"
              onClick={togglePermissionMode}
              className={compact ? 'h-7 px-2 text-xs' : ''}
              leftIcon={
                activeBoard?.permissionMode === 'VIEW_ONLY' ? (
                  <Lock className="h-3 w-3" />
                ) : (
                  <Unlock className="h-3 w-3" />
                )
              }
            >
              {compact
                ? activeBoard?.permissionMode === 'VIEW_ONLY'
                  ? 'Unlock'
                  : 'Lock'
                : activeBoard?.permissionMode === 'VIEW_ONLY'
                ? 'Unlock Edits'
                : 'Lock View-Only'}
            </Button>
          )}
          <Button
            size="sm"
            variant="secondary"
            onClick={exportPng}
            className={compact ? 'h-7 px-2 text-xs' : ''}
            leftIcon={<Download className="h-3 w-3" />}
          >
            PNG
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={exportPdf}
            className={compact ? 'h-7 px-2 text-xs' : ''}
            leftIcon={<FileDown className="h-3 w-3" />}
          >
            PDF
          </Button>
          {!isReadOnly && (
            <Button
              size="sm"
              variant="danger"
              onClick={() => setClearConfirmOpen(true)}
              className={compact ? 'h-7 px-2 text-xs' : ''}
              leftIcon={<Trash2 className="h-3 w-3" />}
            >
              Clear
            </Button>
          )}
        </div>
      </div>

      {/* Tool Strip */}
      <Card
        padding="sm"
        className={`flex flex-wrap items-center justify-between ${
          compact ? 'gap-1.5 px-2 py-1' : 'gap-2'
        }`}
      >
        <div className="flex flex-wrap items-center gap-0.5">
          {toolButtons.map((tb) => {
            const Icon = tb.icon;
            return (
              <button
                key={tb.id}
                type="button"
                title={tb.label}
                onClick={() => setTool(tb.id)}
                className={`flex items-center gap-1 rounded-lg transition-colors cursor-pointer ${
                  compact ? 'px-2 py-1 text-xs' : 'px-2.5 py-1.5 text-xs'
                } font-medium ${
                  tool === tb.id
                    ? 'nexora-whiteboard-tool--active font-semibold'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface-highlight)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className={compact ? 'hidden xl:inline' : 'hidden md:inline'}>{tb.label}</span>
              </button>
            );
          })}
          {tool === 'laser' && (
            <div className="ml-1 flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-1.5 py-0.5">
              <span className="px-1.5 text-xs font-medium text-[var(--text-secondary)]">
                Dual Glow
              </span>
              {([2, 5] as const).map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setLaserDurationSec(sec)}
                  title={`Disappears after ${sec} seconds`}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    laserDurationSec === sec
                      ? 'nexora-whiteboard-tool--active font-semibold'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--surface-highlight)]'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>
          )}
          {tool === 'eraser' && !isReadOnly && (
            <div className="ml-1 flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-1.5 py-0.5">
              <span className="px-1.5 text-xs font-semibold text-[var(--text-primary)]">
                Brush
              </span>
              <button
                type="button"
                onClick={handleEraseAllInk}
                title="Erase all drawn strokes & shapes (keeps PDF/Images safe)"
                className="rounded-lg bg-[#E86F68]/25 px-2.5 py-1 text-xs font-medium text-[#FBCACF] hover:bg-[#E86F68]/45 cursor-pointer"
              >
                Erase All Ink
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1" aria-label="Ink color palette">
            <span className="mr-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
              Ink
            </span>
            {COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                onClick={() => setColor(c.hex)}
                title={c.label}
                aria-label={c.label}
                className={`rounded-full border-2 transition-transform cursor-pointer ${
                  compact ? 'h-4 w-4' : 'h-5 w-5'
                } ${
                  color.toLowerCase() === c.hex.toLowerCase()
                    ? 'border-[#D9F45A] scale-115 ring-1 ring-white/50'
                    : 'border-white/35'
                }`}
                style={{ backgroundColor: c.hex }}
              />
            ))}
            <label
              title="Custom ink color"
              className={`relative flex cursor-pointer items-center justify-center overflow-hidden rounded-full border border-white/40 bg-white/10 text-xs font-bold text-white ${
                compact ? 'h-4 w-4' : 'h-5 w-5'
              }`}
            >
              <span>+</span>
              <input
                type="color"
                aria-label="Custom ink color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>
          </div>

          <span className="h-4 w-px bg-[var(--border-subtle)]" aria-hidden="true" />

          <div className="flex items-center gap-1" aria-label="Board background color palette">
            <span className="mr-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
              Board
            </span>
            {BOARD_COLORS.map((bc) => (
              <button
                key={bc.hex}
                type="button"
                disabled={isReadOnly}
                onClick={() => void handleBoardColorChange(bc.hex)}
                title={bc.label}
                aria-label={bc.label}
                className={`rounded-md border-2 transition-transform cursor-pointer disabled:opacity-45 ${
                  compact ? 'h-4 w-4' : 'h-5 w-5'
                } ${
                  boardColor.toLowerCase() === bc.hex.toLowerCase()
                    ? 'border-[#D9F45A] scale-115 ring-1 ring-[#D9F45A]/50'
                    : 'border-white/35'
                }`}
                style={{ backgroundColor: bc.hex }}
              />
            ))}
            <label
              title="Custom board color"
              className={`relative flex cursor-pointer items-center justify-center overflow-hidden rounded-md border border-white/40 bg-white/10 text-xs font-bold text-white ${
                compact ? 'h-4 w-4' : 'h-5 w-5'
              } ${isReadOnly ? 'pointer-events-none opacity-45' : ''}`}
            >
              <span>+</span>
              <input
                type="color"
                aria-label="Custom board color"
                disabled={isReadOnly}
                value={boardColor}
                onChange={(e) => void handleBoardColorChange(e.target.value)}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>
          </div>

          <input
            type="range"
            min={1}
            max={20}
            value={brushSize}
            onChange={(e) => setBrushSize(Number(e.target.value))}
            title={`Brush / Eraser size (${brushSize})`}
            className={`${compact ? 'w-14' : 'w-20'} accent-[var(--accent-primary)]`}
          />

          <div className="flex items-center gap-0.5">
            <Button
              size="icon"
              variant="ghost"
              className={compact ? 'h-7 w-7' : ''}
              onClick={handleUndo}
              disabled={undoStack.length === 0}
            >
              <Undo2 className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className={compact ? 'h-7 w-7' : ''}
              onClick={handleRedo}
              disabled={redoStack.length === 0}
            >
              <Redo2 className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className={compact ? 'h-7 w-7' : ''}
              onClick={() => setZoom((z) => Math.max(0.4, z - 0.15))}
              title="Zoom out"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </Button>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
                scrollContainerRef.current?.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
              }}
              title="Reset zoom & scroll to top"
              className="font-mono text-xs w-11 text-center text-[var(--text-primary)] hover:text-[#D9F45A] cursor-pointer"
            >
              {Math.round(zoom * 100)}%
            </button>
            <Button
              size="icon"
              variant="ghost"
              className={compact ? 'h-7 w-7' : ''}
              onClick={() => setZoom((z) => Math.min(2.5, z + 0.15))}
              title="Zoom in (scroll to read full page)"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </Card>

      {/* Main Workspace: Scrollable Canvas Stage + Optional File Discussion & Explanation Panel */}
      <div className="flex min-h-0 flex-1 gap-3">
        <div
          ref={scrollContainerRef}
          style={{ backgroundColor: boardColor }}
          className="relative flex-1 overflow-auto rounded-2xl border border-[var(--border-subtle)]"
        >
          {!activeBoard && boards.length === 0 && !meetingId && (
            <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center p-6 text-center">
              <p
                className={`font-display text-lg font-bold ${
                  isLightBoard ? 'text-[#092B1B]' : 'text-[#F5F8F2]'
                }`}
              >
                Create a Whiteboard to Start Collaborating
              </p>
              <p className={`mt-1 text-sm ${isLightBoard ? 'text-[#1E4631]' : 'text-[#B7CDBB]'}`}>
                Insert images, PDFs, or Word docs, sketch with Pen, add Sticky Notes, and write Brief or Detailed explanations.
              </p>
            </div>
          )}

          <div style={{ width: stageW, height: stageH, position: 'relative' }}>
            <canvas
              ref={canvasRef}
              style={{ width: stageW, height: stageH }}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={finishDragOrDraw}
              onPointerLeave={finishDragOrDraw}
              className="z-0 block touch-none cursor-crosshair"
            />

            {/* Embedded File Frame Headers (Move, Page Nav, Resize, Explain & Discuss, Delete) */}
            {fileObjects.map((obj) => {
              const fp = obj.payloadJson as unknown as EmbeddedFilePayload;
              const left = Number(fp.x || 16) * zoom + pan.x;
              const top = Number(fp.y || 12) * zoom + pan.y;
              const width = Number(fp.width || 720) * zoom;
              const currentPage = Math.max(1, Number(fp.currentPage || 1));
              const totalPages = Math.max(1, Number(fp.pagesCount || 1));

              return (
                <div
                  key={`hdr-${obj.id}`}
                  style={{ left, top, width: Math.max(280, width) }}
                  className="pointer-events-auto absolute z-10 flex items-center justify-between gap-2 rounded-t-[13px] border-b border-[#91CBA3]/25 bg-[#0D3824]/95 px-2.5 py-1.5 backdrop-blur-md"
                >
                <div
                  onPointerDown={(e) => {
                    if (isReadOnly) return;
                    e.stopPropagation();
                    dragFileRef.current = {
                      objId: obj.id,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      origX: Number(fp.x || 60),
                      origY: Number(fp.y || 80),
                    };
                  }}
                  title={isReadOnly ? fp.fileName : 'Drag to reposition on whiteboard'}
                  className="flex min-w-0 flex-1 items-center gap-1.5 cursor-grab active:cursor-grabbing"
                >
                  <Move className="h-3.5 w-3.5 shrink-0 text-[#91CBA3]" />
                  {fp.kind === 'image' ? (
                    <ImageIcon className="h-3.5 w-3.5 shrink-0 text-[#D9F45A]" />
                  ) : (
                    <FileText className="h-3.5 w-3.5 shrink-0 text-[#D9F45A]" />
                  )}
                  <span className="truncate text-xs font-semibold text-[#F5F8F2]">
                    {fp.fileName}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {(fp.kind === 'pdf' || totalPages > 1) && (
                    <div className="flex items-center gap-0.5 rounded-lg bg-[#092B1B]/80 px-1 py-0.5">
                      <button
                        type="button"
                        disabled={currentPage <= 1 || isReadOnly}
                        onClick={() =>
                          updateObjectPayload(obj, { currentPage: Math.max(1, currentPage - 1) })
                        }
                        className="rounded p-0.5 text-[#F5F8F2] hover:bg-white/10 disabled:opacity-40 cursor-pointer"
                        title="Previous page"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>
                      <span className="px-1 font-mono text-xs text-[#E8F7A0]">
                        {currentPage}/{totalPages}
                      </span>
                      <button
                        type="button"
                        disabled={currentPage >= totalPages || isReadOnly}
                        onClick={() =>
                          updateObjectPayload(obj, {
                            currentPage: Math.min(totalPages, currentPage + 1),
                          })
                        }
                        className="rounded p-0.5 text-[#F5F8F2] hover:bg-white/10 disabled:opacity-40 cursor-pointer"
                        title="Next page"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}

                  {!isReadOnly && (
                    <button
                      type="button"
                      onClick={() => {
                        const fitW = Math.max(660, Math.round((viewportSize.w || 900) - 36));
                        const expanded = Number(fp.width || 720) >= fitW + 120;
                        updateObjectPayload(obj, {
                          width: expanded ? fitW : Math.round(fitW * 1.35),
                        });
                      }}
                      title="Expand / Fit PDF size"
                      className="rounded-lg bg-white/10 p-1 text-[#F5F8F2] hover:bg-white/20 cursor-pointer"
                    >
                      {Number(fp.width || 560) >= 820 ? (
                        <Minimize2 className="h-3.5 w-3.5" />
                      ) : (
                        <Maximize2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFileObjId(obj.id);
                      setStudioOpen(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#D9F45A] px-2 py-0.5 text-xs font-bold text-[#092B1B] hover:bg-[#E8F7A0] cursor-pointer"
                  >
                    <BookOpen className="h-3 w-3" />
                    Explain
                  </button>

                  {!isReadOnly && (
                    <button
                      type="button"
                      onClick={() => handleDeleteObject(obj.id)}
                      title="Remove from board"
                      className="rounded-lg bg-[#E86F68]/20 p-1 text-[#FBCACF] hover:bg-[#E86F68]/40 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {/* Shared Sticky Notes with Voting */}
          {stickyNotes.map((note) => {
            const p = note.payloadJson;
            const x = Number(p.x || 60) * zoom + pan.x;
            const y = Number(p.y || 60) * zoom + pan.y;
            const bg = (p.color as string) || '#328B58';
            return (
              <div
                key={note.id}
                style={{ left: x, top: y, borderColor: bg }}
                className="absolute z-15 w-56 rounded-2xl border-2 bg-[var(--bg-card)]/95 p-3 shadow-xl backdrop-blur-md"
              >
                <p className="text-xs font-medium text-[var(--text-primary)] whitespace-pre-wrap">
                  {String(p.text || '')}
                </p>
                <div className="mt-2.5 flex items-center justify-between border-t border-white/10 pt-2">
                  <span className="text-xs text-[var(--text-secondary)]">Sticky Note</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleVote(note.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-0.5 text-xs font-semibold text-white hover:bg-[var(--accent-primary)] hover:text-[#092B1B] cursor-pointer"
                    >
                      <ThumbsUp className="h-3 w-3" /> {note.votesCount}
                    </button>
                    {!isReadOnly && (
                      <button
                        type="button"
                        onClick={() => handleDeleteObject(note.id)}
                        title="Remove sticky note"
                        className="rounded-lg p-1 text-[var(--text-secondary)] hover:text-[#E86F68] cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {/* Collaborator Live Cursors */}
          {Object.values(cursors).map((c) => (
            <div
              key={c.userId}
              style={{
                left: c.x * zoom + pan.x,
                top: c.y * zoom + pan.y,
              }}
              className="pointer-events-none absolute z-20 flex items-center gap-1 -translate-x-1 -translate-y-1"
            >
              <span
                className="h-3 w-3 rounded-full border-2 border-white shadow"
                style={{ backgroundColor: c.color }}
              />
              <span
                className="rounded-md px-1.5 py-0.5 text-xs font-semibold text-[#092B1B] shadow"
                style={{ backgroundColor: c.color }}
              >
                {c.displayName}
              </span>
            </div>
          ))}
          </div>
        </div>

        {/* Right Panel: File Explanation (Brief / Detailed) & Meeting Discussion */}
        {studioOpen && (
          <div className="flex w-80 sm:w-96 shrink-0 flex-col rounded-2xl border border-[#D9F45A]/20 bg-[var(--bg-secondary)] p-4 overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2.5">
              <div>
                <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
                  Explain &amp; Elaborate
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Brief overview, deep dive &amp; team notes
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStudioOpen(false)}
                className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-white/10 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {fileObjects.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center p-4 text-center">
                <FileText className="h-10 w-10 text-[#91CBA3]/70" />
                <p className="mt-3 text-sm font-semibold text-[var(--text-primary)]">
                  No File or Image Inserted Yet
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  Insert an Image, PDF, or Word Doc onto the whiteboard to annotate it with Pen/Sticky Notes and write or generate Brief and Detailed explanations.
                </p>
                <Button
                  size="sm"
                  className="mt-4"
                  onClick={openInsertModal}
                  disabled={isReadOnly}
                  leftIcon={<FileUp className="h-3.5 w-3.5" />}
                >
                  Insert File / Image
                </Button>
              </div>
            ) : (
              <>
                {/* Inserted File Selector */}
                <div className="mt-2.5 flex gap-1.5 overflow-x-auto pb-1">
                  {fileObjects.map((f) => {
                    const p = f.payloadJson as unknown as EmbeddedFilePayload;
                    const active = selectedFileObj?.id === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setSelectedFileObjId(f.id)}
                        className={`shrink-0 rounded-xl px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                          active
                            ? 'bg-[#D9F45A] text-[#092B1B]'
                            : 'bg-white/5 text-[var(--text-secondary)] hover:bg-white/10'
                        }`}
                      >
                        {p.fileName}
                      </button>
                    );
                  })}
                </div>

                {/* Mode Tabs: Brief | Detailed | Discuss */}
                <div className="mt-3 grid grid-cols-3 gap-1 rounded-xl bg-black/20 p-1">
                  {(['brief', 'detailed', 'discuss'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setStudioTab(tab)}
                      className={`rounded-lg py-1.5 text-xs font-semibold capitalize cursor-pointer transition-colors ${
                        studioTab === tab
                          ? 'bg-[#238653] text-white'
                          : 'text-[var(--text-secondary)] hover:text-white'
                      }`}
                    >
                      {tab === 'brief' ? 'Brief' : tab === 'detailed' ? 'Detailed' : 'Discuss'}
                    </button>
                  ))}
                </div>

                {/* Brief or Detailed Explanation Tab */}
                {(studioTab === 'brief' || studioTab === 'detailed') && selectedFilePayload && (
                  <div className="mt-3 flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pr-0.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--text-secondary)]">
                        {studioTab === 'brief'
                          ? 'Brief Explanation (Quick Summary)'
                          : 'Detailed Explanation (Full Elaboration)'}
                      </span>
                      <Button
                        size="sm"
                        variant="secondary"
                        isLoading={generatingAi === studioTab}
                        onClick={() => handleGenerateAiExplanation(studioTab)}
                        leftIcon={<Sparkles className="h-3.5 w-3.5 text-[#D9F45A]" />}
                      >
                        {studioTab === 'brief' ? 'AI Brief' : 'AI Detailed'}
                      </Button>
                    </div>

                    <textarea
                      value={studioTab === 'brief' ? briefDraft : detailedDraft}
                      disabled={isReadOnly}
                      rows={compact ? 6 : 10}
                      onChange={(e) =>
                        studioTab === 'brief'
                          ? setBriefDraft(e.target.value)
                          : setDetailedDraft(e.target.value)
                      }
                      placeholder={
                        studioTab === 'brief'
                          ? 'Write a concise 3-5 line brief summary for the meeting...'
                          : 'Elaborate section by section, technical decisions, examples, and next steps...'
                      }
                      className="min-h-[140px] w-full shrink-0 flex-1 resize-y rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 text-xs leading-relaxed text-[var(--text-primary)] focus:border-[#D9F45A] focus:outline-none"
                    />

                    <div className="flex flex-wrap gap-2">
                      {!isReadOnly && (
                        <Button
                          size="sm"
                          isLoading={savingExplanation}
                          onClick={() => handleSaveExplanation(studioTab)}
                        >
                          Save {studioTab === 'brief' ? 'Brief' : 'Detailed'}
                        </Button>
                      )}
                      {!isReadOnly && (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={!(studioTab === 'brief' ? briefDraft : detailedDraft).trim()}
                          onClick={() =>
                            handlePinAsSticky(
                              studioTab === 'brief' ? briefDraft : detailedDraft,
                              studioTab === 'brief' ? 'Brief' : 'Detailed'
                            )
                          }
                          leftIcon={<Pin className="h-3.5 w-3.5" />}
                        >
                          Pin as Sticky Note
                        </Button>
                      )}
                    </div>

                    {selectedFilePayload.extractedText && (
                      <div className="mt-1 rounded-xl border border-white/10 bg-black/20 p-2.5">
                        <button
                          type="button"
                          onClick={() => setShowRawText((v) => !v)}
                          className="flex w-full items-center justify-between text-xs font-semibold text-[#91CBA3] cursor-pointer"
                        >
                          <span>Extracted Document Text</span>
                          <span>{showRawText ? 'Hide' : 'Show'}</span>
                        </button>
                        {showRawText && (
                          <pre className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap font-sans text-xs text-[var(--text-secondary)]">
                            {selectedFilePayload.extractedText}
                          </pre>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Live File Discussion Thread */}
                {studioTab === 'discuss' && selectedFilePayload && (
                  <div className="mt-3 flex min-h-0 flex-1 flex-col gap-2.5">
                    <div className="flex-1 space-y-2 overflow-y-auto pr-1">
                      {(selectedFilePayload.discussionNotes || []).length === 0 ? (
                        <div className="rounded-xl bg-white/5 p-3 text-center text-xs text-[var(--text-secondary)]">
                          <MessageSquare className="mx-auto mb-1.5 h-5 w-5 opacity-70" />
                          No discussion points yet on {selectedFilePayload.fileName}. Add your elaboration below.
                        </div>
                      ) : (
                        (selectedFilePayload.discussionNotes || []).map((note) => (
                          <div key={note.id} className="rounded-xl bg-white/5 p-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-[#D9F45A]">
                                {note.authorName}
                              </span>
                              {!isReadOnly && (
                                <button
                                  type="button"
                                  onClick={() => handlePinAsSticky(note.text, note.authorName)}
                                  title="Pin comment as Sticky Note"
                                  className="text-xs text-[#91CBA3] hover:text-[#D9F45A] cursor-pointer"
                                >
                                  Pin Note
                                </button>
                              )}
                            </div>
                            <p className="mt-1 text-xs text-[var(--text-primary)] whitespace-pre-wrap">
                              {note.text}
                            </p>
                          </div>
                        ))
                      )}
                    </div>

                    {!isReadOnly && (
                      <form onSubmit={handleAddDiscussionNote} className="flex gap-1.5 pt-2 border-t border-white/10">
                        <input
                          value={discussDraft}
                          onChange={(e) => setDiscussDraft(e.target.value)}
                          placeholder="Add point or elaborate on file..."
                          className="flex-1 rounded-xl border border-white/15 bg-[var(--bg-input)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[#D9F45A] focus:outline-none"
                        />
                        <Button size="icon" type="submit" aria-label="Post discussion note">
                          <Send className="h-3.5 w-3.5" />
                        </Button>
                      </form>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".png,.jpg,.jpeg,.webp,.gif,.pdf,.doc,.docx,.txt,.md,.csv,.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleUploadAndInsert(f);
        }}
      />

      {/* Insert File / Image / PDF / Doc Modal */}
      <Modal
        open={insertFileOpen}
        onClose={() => setInsertFileOpen(false)}
        title="Insert Image, PDF, or Document"
        subtitle="Upload from your computer or reuse an existing workspace file to annotate with Pen & Sticky Notes."
        size="md"
      >
        <div className="space-y-4">
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f) handleUploadAndInsert(f);
            }}
            onClick={() => !insertingFile && fileInputRef.current?.click()}
            className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#91CBA3]/45 bg-[#10452C]/35 p-6 text-center hover:border-[#D9F45A]"
          >
            <FileUp className="h-9 w-9 text-[#D9F45A]" />
            <p className="mt-2 text-sm font-semibold text-[#F5F8F2]">
              {insertingFile
                ? uploadProgress !== null
                  ? `Uploading & preparing... ${uploadProgress}%`
                  : 'Extracting pages & text...'
                : 'Click to browse or drop Image / PDF / DOC / DOCX'}
            </p>
            <p className="mt-1 text-xs text-[#B7CDBB]">
              Supports PNG, JPG, WEBP, GIF, PDF (multi-page), DOC, DOCX, TXT, MD, CSV
            </p>
          </div>

          {workspaceFiles.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Or Insert Existing Workspace File
              </p>
              <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                {workspaceFiles.map((wf) => (
                  <button
                    key={wf.id}
                    type="button"
                    disabled={insertingFile}
                    onClick={() => handleInsertExistingFile(wf.id)}
                    className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-left text-xs hover:border-[#D9F45A]/50 hover:bg-white/10 cursor-pointer"
                  >
                    <span className="truncate font-semibold text-[var(--text-primary)]">
                      {wf.originalName}
                    </span>
                    <span className="shrink-0 text-[#D9F45A]">Insert</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* Add Text Label Modal */}
      <Modal
        open={Boolean(textModalPoint)}
        onClose={() => setTextModalPoint(null)}
        title="Add Text Annotation"
        size="sm"
      >
        <form onSubmit={handleSubmitTextLabel} className="space-y-4">
          <Input
            label="Label Text"
            required
            autoFocus
            placeholder="Highlight key point or diagram label..."
            value={textInputDraft}
            onChange={(e) => setTextInputDraft(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setTextModalPoint(null)}>
              Cancel
            </Button>
            <Button type="submit">Add to Board</Button>
          </div>
        </form>
      </Modal>

      {/* Add Sticky Note Modal */}
      <Modal
        open={Boolean(stickyModalPoint)}
        onClose={() => setStickyModalPoint(null)}
        title="Add Sticky Note"
        size="sm"
      >
        <form onSubmit={handleSubmitSticky} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]">
              Note / Elaboration
            </label>
            <textarea
              required
              autoFocus
              rows={4}
              placeholder="Write discussion note, explanation, or action item..."
              value={stickyInputDraft}
              onChange={(e) => setStickyInputDraft(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 text-sm text-[var(--text-primary)] focus:border-[#D9F45A] focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setStickyModalPoint(null)}>
              Cancel
            </Button>
            <Button type="submit">Drop Sticky Note</Button>
          </div>
        </form>
      </Modal>

      {/* Create Board Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Whiteboard" size="sm">
        <form onSubmit={createBoard} className="space-y-4">
          <Input
            label="Board Title"
            required
            placeholder="Architecture & Document Review"
            value={newBoardTitle}
            onChange={(e) => setNewBoardTitle(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create Board</Button>
          </div>
        </form>
      </Modal>

      {/* Clear Confirmation Modal */}
      <Modal
        open={clearConfirmOpen}
        onClose={() => setClearConfirmOpen(false)}
        title="Clear Collaborative Board?"
        subtitle="This removes all strokes, inserted files, and sticky notes for all participants."
        size="sm"
      >
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setClearConfirmOpen(false)}>
            Cancel
          </Button>
          <Button variant="danger" onClick={handleClearConfirmed}>
            Confirm Clear
          </Button>
        </div>
      </Modal>
    </div>
  );
};
