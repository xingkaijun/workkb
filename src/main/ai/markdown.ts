import { promises as fs } from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import type { AiNoteMetadata } from '../types';
import type { NoteIndexEntry, NoteWriteResult } from './types';

interface SourceFile {
  name: string;
  attachmentPath?: string; // relative path from notesRoot, e.g. "attachments/2026-02-27/photo.png"
}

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
    const attempt = `${stem} (${i})${ext}`;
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
  return `\n## 相关链接\n${lines}\n`;
}

function attachmentsSection(sourceFiles: SourceFile[]): string {
  const withAttachments = sourceFiles.filter((f) => f.attachmentPath);
  if (withAttachments.length === 0) return '';

  const lines = withAttachments.map((f) => {
    // Use the actual attachment path extension (not the DropItem name which could differ)
    const ext = path.extname(f.attachmentPath!).toLowerCase();
    const isImage = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.svg', '.tiff'].includes(ext);
    // Use Obsidian wiki-link format
    if (isImage) {
      return `![[${f.attachmentPath}]]`;
    }
    return `[[${f.attachmentPath}|${f.name}]]`;
  });

  return `\n## 附件\n${lines.join('\n')}\n`;
}

export async function writeNewNote(params: {
  notesRoot: string;
  notesCategory: string;
  metadata: AiNoteMetadata;
  sourceFiles: SourceFile[];
  extractedText: string;
  related: NoteIndexEntry[];
  userDescription?: string;
}): Promise<NoteWriteResult> {
  try {
    const sub = params.metadata.fixed_fields?.subfolder || '';
    const folder = path.join(params.notesRoot, params.notesCategory, String(sub));
    await fs.mkdir(folder, { recursive: true });

    const base = safeFilename(params.metadata.title);
    const absPath = await ensureUniqueMdPath(path.join(folder, `${base}.md`));

    const sourceFileNames = params.sourceFiles.map((f) => f.name);

    let content = frontmatter(params.metadata, {
      created: new Date().toISOString(),
      source_files: sourceFileNames.length > 0 ? sourceFileNames : undefined
    });

    // Summary
    content += `\n## 摘要\n${params.metadata.summary || ''}\n`;

    // User description
    if (params.userDescription?.trim()) {
      content += `\n## 补充说明\n${params.userDescription.trim()}\n`;
    }

    // Attachments (Obsidian wiki-links)
    content += attachmentsSection(params.sourceFiles);

    // Related links
    content += relatedSection(params.related);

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
  sourceFiles: SourceFile[];
  extractedText: string;
  related: NoteIndexEntry[];
  userDescription?: string;
  targetNotePath?: string; // explicit target path (from search)
}): Promise<NoteWriteResult> {
  try {
    let targetPath: string | undefined;

    if (params.targetNotePath) {
      // Explicit target
      targetPath = params.targetNotePath;
    } else {
      // Find by title match
      const match =
        params.notesIndex.find((e) => e.absPath === params.targetNotePath) ||
        params.notesIndex.find((e) => e.title.toLowerCase() === params.metadata.title.toLowerCase());
      if (!match) return { ok: false, error: '未找到匹配的笔记', mode: 'append' };
      targetPath = match.absPath;
    }

    const sourceNames = params.sourceFiles.map((f) => f.name).join(', ') || '文本输入';
    const dateStr = new Date().toISOString().slice(0, 10);

    let section = `\n\n---\n\n### 追加: ${sourceNames} (${dateStr})\n\n`;

    if (params.metadata.summary) {
      section += `**摘要:** ${params.metadata.summary}\n\n`;
    }

    if (params.userDescription?.trim()) {
      section += `**补充说明:** ${params.userDescription.trim()}\n\n`;
    }

    // Attachments
    section += attachmentsSection(params.sourceFiles);

    // Related
    section += relatedSection(params.related);

    await fs.appendFile(targetPath, section, 'utf8');
    return { ok: true, notePath: targetPath, mode: 'append' };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'appendToExistingNote failed', mode: 'append' };
  }
}
