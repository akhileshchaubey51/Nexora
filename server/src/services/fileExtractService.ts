import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';

const require = createRequire(import.meta.url);
const mammoth = require('mammoth') as {
  extractRawText: (input: { path: string }) => Promise<{ value: string }>;
};
const { PDFParse } = require('pdf-parse') as {
  PDFParse: new (opts: { data: Uint8Array | Buffer }) => {
    getText: () => Promise<{ text?: string; pages?: Array<{ text?: string; num?: number }>; total?: number }>;
    destroy: () => Promise<void>;
  };
};

export interface ExtractedFileResult {
  kind: 'image' | 'pdf' | 'document';
  extractedText: string;
  pages: string[];
  pagesCount: number;
}

function paginateText(text: string, maxCharsPerPage = 1350): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  const paragraphs = normalized.split(/\n{2,}/);
  const pages: string[] = [];
  let current = '';

  for (const para of paragraphs) {
    if ((current + '\n\n' + para).trim().length > maxCharsPerPage && current.trim()) {
      pages.push(current.trim());
      current = para;
    } else {
      current = current ? `${current}\n\n${para}` : para;
    }
  }
  if (current.trim()) {
    pages.push(current.trim());
  }
  return pages.length > 0 ? pages : [normalized.slice(0, maxCharsPerPage)];
}

function extractLegacyDocText(buffer: Buffer): string {
  const asUtf8 = buffer.toString('utf8');
  if (asUtf8.trimStart().startsWith('{\\rtf')) {
    return asUtf8
      .replace(/\\par[d]?/g, '\n')
      .replace(/\\[a-z]+-?\d*\s?/gi, '')
      .replace(/[{}]/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  // Extract readable ASCII / UTF-16LE runs from binary .doc containers
  const utf16Runs = buffer
    .toString('utf16le')
    .replace(/[^\x20-\x7E\n\r\t]/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  const asciiRuns = asUtf8
    .replace(/[^\x20-\x7E\n\r\t]/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  return utf16Runs.length > asciiRuns.length ? utf16Runs : asciiRuns;
}

export async function extractFileContent(asset: {
  originalName: string;
  storageKey: string;
  mimeType: string;
}): Promise<ExtractedFileResult> {
  const safeName = path.basename(asset.storageKey);
  const fullPath = path.resolve(env.uploadDir, safeName);
  if (!fullPath.startsWith(path.resolve(env.uploadDir))) {
    throw new AppError(400, 'INVALID_PATH', 'Invalid storage reference.');
  }
  if (!fs.existsSync(fullPath)) {
    throw new AppError(404, 'FILE_MISSING_ON_DISK', 'Stored file payload was not found.');
  }

  const ext = path.extname(asset.originalName).toLowerCase();

  if (
    asset.mimeType.startsWith('image/') ||
    ['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext)
  ) {
    return {
      kind: 'image',
      extractedText: '',
      pages: [],
      pagesCount: 1,
    };
  }

  if (asset.mimeType === 'application/pdf' || ext === '.pdf') {
    const buffer = await fs.promises.readFile(fullPath);
    const parser = new PDFParse({ data: buffer });
    try {
      const result = await parser.getText();
      const rawText = (result.text || '').trim();
      const pageItems =
        Array.isArray(result.pages) && result.pages.length > 0
          ? result.pages.map((p) => (p.text || '').trim())
          : paginateText(rawText, 1600);
      return {
        kind: 'pdf',
        extractedText: rawText,
        pages: pageItems,
        pagesCount: result.total || pageItems.length || 1,
      };
    } finally {
      await parser.destroy().catch(() => undefined);
    }
  }

  let text = '';
  if (ext === '.docx') {
    const res = await mammoth.extractRawText({ path: fullPath });
    text = (res.value || '').trim();
  } else if (ext === '.doc') {
    const buf = await fs.promises.readFile(fullPath);
    text = extractLegacyDocText(buf);
  } else {
    text = (await fs.promises.readFile(fullPath, 'utf8')).trim();
  }

  const pages = paginateText(text);
  return {
    kind: 'document',
    extractedText: text,
    pages,
    pagesCount: Math.max(1, pages.length),
  };
}
