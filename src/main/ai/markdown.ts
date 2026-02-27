import { promises as fs } from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import type { AiNoteMetadata, DropItem } from '../types';
import type { NoteIndexEntry, NoteWriteResult } from './types';
import { findBestMatch } from './notesIndex';

function safeFilename(stem: string): string {
  const s = stem
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return s || 'Untitled';
}

async function ensureUniqueMdPath(filePath: string): Promise<string> {
  try {
    await fs.access(filePath);
  } catch {
    return filePath;
  }

  const ext = path.extname(filePath);
  const stem = filePath.slice(0, -ext.length);
  for (let i = 2; i <= 9999; i += 1) {
    const attempt = `${stem}-${i}${ext}`;
    try {
      await fs.access(attempt);
    } catch {
      return attempt;
    }
  }
  return `${stem}-${Date.now()}${ext}`;
}

function frontmatter(metadata: AiNoteMetadata, extras: Record<string, unknown>): string {
  const doc: Record<string, unknown> = {
    title: metadata.title,
    tags: metadata.tags,
    ...metadata.fixed_fields,
    ...extras
  };
  return `---\n${yaml.dump(doc, { lineWidth: 120 }).trim()}\n---\n`;
}

function relatedSection(links: NoteIndexEntry[]): string {
  if (links.length === 0) return '';
  const lines = links.map((e) => `- [[${e.title}]]`).join('\n');
  return `\n\n## Related\n${lines}\n`;
}

export async function writeNewNote(params: {
  notesRoot: string;
  notesCategory: string;
  metadata: AiNoteMetadata;
  item: DropItem;
  extractedText: string;
  related: NoteIndexEntry[];
}): Promise<NoteWriteResult> {
  try {
    const folder = path.join(params.notesRoot, params.notesCategory);
    await fs.mkdir(folder, { recursive: true });

    const base = safeFilename(params.metadata.title);
    const absPath = await ensureUniqueMdPath(path.join(folder, `${base}.md`));

    const content =
      frontmatter(params.metadata, {
        createdAt: new Date().toISOString(),
        sourcePath: params.item.sourcePath,
        sourceFile: `${params.item.name}${params.item.ext}`
      }) +
      `\n## Summary\n${params.metadata.summary || ''}\n\n## Content\n` +
      `${params.extractedText.trim()}\n` +
      relatedSection(params.related);

    await fs.writeFile(absPath, content, 'utf8');
    return { ok: true, notePath: absPath, mode: 'new' };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'writeNewNote failed', mode: 'new' };
  }
}

export async function appendToExistingNote(params: {
  notesRoot: string;
  notesIndex: NoteIndexEntry[];
  metadata: AiNoteMetadata;
  item: DropItem;
  extractedText: string;
  related: NoteIndexEntry[];
}): Promise<NoteWriteResult> {
  try {
    const target = findBestMatch(params.notesIndex, params.metadata.title);
    if (!target) {
      return { ok: false, error: 'No matching existing note found', mode: 'append' };
    }

    const section =
      `\n\n---\n\n### Imported: ${params.item.name}${params.item.ext} (${new Date().toISOString().slice(0, 10)})\n\n` +
      `**Summary:** ${params.metadata.summary || ''}\n\n` +
      `${params.extractedText.trim()}\n` +
      relatedSection(params.related);

    await fs.appendFile(target.absPath, section, 'utf8');
    return { ok: true, notePath: target.absPath, mode: 'append' };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'appendToExistingNote failed', mode: 'append' };
  }
}
