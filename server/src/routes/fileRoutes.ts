import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { requireAuth } from '../middleware/auth.js';
import { env } from '../config/env.js';
import { getPrisma } from '../db/client.js';
import { AppError } from '../middleware/errorHandler.js';
import { recordAuditLog } from '../services/auditService.js';
import { extractFileContent } from '../services/fileExtractService.js';

fs.mkdirSync(env.uploadDir, { recursive: true });

const ALLOWED_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.pdf',
  '.txt',
  '.md',
  '.csv',
  '.json',
  '.doc',
  '.docx',
  '.xlsx',
  '.pptx',
  '.zip',
]);

const ALLOWED_MIME_PREFIXES = ['image/', 'text/', 'application/pdf', 'application/json', 'application/zip'];
const ALLOWED_EXACT_MIMES = new Set([
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/octet-stream',
]);

function isAllowedFile(originalName: string, mimeType: string): boolean {
  const ext = path.extname(originalName).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) return false;
  if (ALLOWED_EXACT_MIMES.has(mimeType)) return true;
  return ALLOWED_MIME_PREFIXES.some((prefix) => mimeType.startsWith(prefix));
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, env.uploadDir),
  filename: (_req, file, cb) => {
    const safeExt = path.extname(path.basename(file.originalname)).toLowerCase().replace(/[^.a-z0-9]/g, '');
    const key = `${Date.now()}-${crypto.randomBytes(16).toString('hex')}${safeExt}`;
    cb(null, key);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: env.maxFileSizeBytes },
  fileFilter: (_req, file, cb) => {
    if (!isAllowedFile(file.originalname, file.mimetype)) {
      cb(new AppError(400, 'UNSUPPORTED_FILE_TYPE', 'This file type or extension is not permitted.'));
      return;
    }
    cb(null, true);
  },
});

export const fileRouter = Router();
fileRouter.use(requireAuth);

fileRouter.get('/', async (req, res, next) => {
  try {
    const prisma = getPrisma();
    const userId = req.auth!.sub;
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const teamId = typeof req.query.teamId === 'string' ? req.query.teamId : undefined;

    const files = await prisma.fileAsset.findMany({
      where: {
        OR: [{ ownerId: userId }, { visibility: { not: 'PRIVATE' } }],
        ...(q ? { originalName: { contains: q, mode: 'insensitive' } } : {}),
        ...(teamId ? { teamId } : {}),
      },
      include: {
        owner: { select: { id: true, email: true, profile: true } },
        team: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({ files });
  } catch (err) {
    next(err);
  }
});

fileRouter.post('/upload', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) {
      throw new AppError(400, 'NO_FILE', 'No file was provided.');
    }

    const prisma = getPrisma();
    const filePath = path.resolve(env.uploadDir, path.basename(req.file.filename));
    const buffer = await fs.promises.readFile(filePath);
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

    const visibility =
      typeof req.body.visibility === 'string' &&
      ['PRIVATE', 'TEAM', 'MEETING', 'ORGANIZATION'].includes(req.body.visibility)
        ? (req.body.visibility as 'PRIVATE' | 'TEAM' | 'MEETING' | 'ORGANIZATION')
        : 'TEAM';

    const asset = await prisma.fileAsset.create({
      data: {
        ownerId: req.auth!.sub,
        teamId: typeof req.body.teamId === 'string' && req.body.teamId ? req.body.teamId : null,
        meetingId:
          typeof req.body.meetingId === 'string' && req.body.meetingId ? req.body.meetingId : null,
        folderName:
          typeof req.body.folderName === 'string' && req.body.folderName
            ? req.body.folderName.slice(0, 60)
            : 'General',
        originalName: path.basename(req.file.originalname),
        storageKey: path.basename(req.file.filename),
        mimeType: req.file.mimetype,
        sizeBytes: req.file.size,
        visibility,
        sha256,
      },
      include: {
        owner: { select: { id: true, email: true, profile: true } },
      },
    });

    await recordAuditLog({
      actorId: req.auth!.sub,
      action: 'FILE_UPLOAD',
      targetType: 'FileAsset',
      targetId: asset.id,
      metadata: { originalName: asset.originalName, sizeBytes: asset.sizeBytes },
    });

    res.status(201).json({ file: asset });
  } catch (err) {
    next(err);
  }
});

fileRouter.get('/:id/download', async (req, res, next) => {
  try {
    const prisma = getPrisma();
    const asset = await prisma.fileAsset.findUnique({ where: { id: req.params.id } });
    if (!asset) throw new AppError(404, 'FILE_NOT_FOUND', 'File not found.');

    if (
      asset.visibility === 'PRIVATE' &&
      asset.ownerId !== req.auth!.sub &&
      req.auth!.role !== 'PLATFORM_ADMIN'
    ) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have access to this private file.');
    }

    // Strict path-traversal safe resolution
    const safeName = path.basename(asset.storageKey);
    const fullPath = path.resolve(env.uploadDir, safeName);
    if (!fullPath.startsWith(path.resolve(env.uploadDir))) {
      throw new AppError(400, 'INVALID_PATH', 'Invalid storage reference.');
    }
    if (!fs.existsSync(fullPath)) {
      throw new AppError(404, 'FILE_MISSING_ON_DISK', 'Stored file payload was not found.');
    }

    const inline = req.query.inline === '1' && (asset.mimeType.startsWith('image/') || asset.mimeType === 'application/pdf' || asset.mimeType.startsWith('text/'));
    res.setHeader('Content-Type', asset.mimeType);
    res.setHeader(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(asset.originalName)}"`
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(fullPath);
  } catch (err) {
    next(err);
  }
});

fileRouter.get('/:id/extract', async (req, res, next) => {
  try {
    const prisma = getPrisma();
    const asset = await prisma.fileAsset.findUnique({ where: { id: req.params.id } });
    if (!asset) throw new AppError(404, 'FILE_NOT_FOUND', 'File not found.');

    if (
      asset.visibility === 'PRIVATE' &&
      asset.ownerId !== req.auth!.sub &&
      req.auth!.role !== 'PLATFORM_ADMIN'
    ) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have access to this private file.');
    }

    const extracted = await extractFileContent(asset);
    res.json({
      id: asset.id,
      originalName: asset.originalName,
      mimeType: asset.mimeType,
      sizeBytes: asset.sizeBytes,
      ...extracted,
    });
  } catch (err) {
    next(err);
  }
});

fileRouter.delete('/:id', async (req, res, next) => {
  try {
    const prisma = getPrisma();
    const asset = await prisma.fileAsset.findUnique({ where: { id: req.params.id } });
    if (!asset) throw new AppError(404, 'FILE_NOT_FOUND', 'File not found.');

    const isAdmin = ['TEAM_ADMIN', 'PLATFORM_ADMIN'].includes(req.auth!.role);
    if (asset.ownerId !== req.auth!.sub && !isAdmin) {
      throw new AppError(403, 'FORBIDDEN', 'Only the file owner or an administrator can delete this file.');
    }

    const safeName = path.basename(asset.storageKey);
    const fullPath = path.resolve(env.uploadDir, safeName);
    if (fullPath.startsWith(path.resolve(env.uploadDir)) && fs.existsSync(fullPath)) {
      await fs.promises.unlink(fullPath).catch(() => undefined);
    }

    await prisma.fileAsset.delete({ where: { id: asset.id } });
    await recordAuditLog({
      actorId: req.auth!.sub,
      action: 'FILE_DELETE',
      targetType: 'FileAsset',
      targetId: asset.id,
      metadata: { originalName: asset.originalName },
    });

    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});
