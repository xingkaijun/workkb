import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { AppSettings, DropItem, DropResult } from './types';

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function getDateDirName(mode: AppSettings['dateFolderMode'], date = new Date()): string {
  const y = String(date.getFullYear());
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());

  if (mode === 'none') return '';
  if (mode === 'month') return `${y}-${m}`;
  return `${y}-${m}-${d}`;
}

function safeBaseName(name: string): string {
  return name.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').trim() || 'untitled';
}

async function ensureUniquePath(filePath: string): Promise<string> {
  try {
    await fs.access(filePath);
  } catch {
    return filePath;
  }

  const ext = path.extname(filePath);
  const stem = filePath.slice(0, -ext.length);
  for (let i = 1; i <= 9999; i += 1) {
    const attempt = `${stem}-${i}${ext}`;
    try {
      await fs.access(attempt);
    } catch {
      return attempt;
    }
  }

  const rand = crypto.randomUUID().slice(0, 8);
  return `${stem}-${rand}${ext}`;
}

export async function toDropItems(paths: string[]): Promise<DropItem[]> {
  const items: DropItem[] = [];

  for (const sourcePath of paths) {
    try {
      const stat = await fs.stat(sourcePath);
      if (!stat.isFile()) continue;
      const ext = path.extname(sourcePath);
      const name = path.basename(sourcePath, ext);
      items.push({
        id: crypto.randomUUID(),
        sourcePath,
        name,
        ext,
        sizeBytes: stat.size
      });
    } catch {
      // skip unreadable files
    }
  }

  return items;
}

export async function dropFiles(items: DropItem[], settings: AppSettings): Promise<DropResult[]> {
  if (!settings.destinationDir) {
    return items.map((item) => ({
      id: item.id,
      sourcePath: item.sourcePath,
      status: 'ok',
      message: 'Skipped copying archive (dest not set)'
    }));
  }

  const dateFolder = getDateDirName(settings.dateFolderMode);
  const baseDir = dateFolder ? path.join(settings.destinationDir, dateFolder) : settings.destinationDir;
  await fs.mkdir(baseDir, { recursive: true });

  const results: DropResult[] = [];
  for (const item of items) {
    try {
      const finalName = settings.preserveFilename
        ? `${safeBaseName(item.name)}${item.ext}`
        : `${safeBaseName(item.name)}-${Date.now()}${item.ext}`;
      const targetPath = await ensureUniquePath(path.join(baseDir, finalName));
      await fs.copyFile(item.sourcePath, targetPath);
      results.push({
        id: item.id,
        sourcePath: item.sourcePath,
        targetPath,
        status: 'ok',
        message: 'Imported'
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      results.push({
        id: item.id,
        sourcePath: item.sourcePath,
        status: 'error',
        message
      });
    }
  }

  return results;
}
