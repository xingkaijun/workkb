import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { NoteIndexEntry } from './types';

export async function buildNotesIndex(notesRoot: string): Promise<NoteIndexEntry[]> {
  const out: NoteIndexEntry[] = [];
  if (!notesRoot) return out;

  async function walk(dir: string): Promise<void> {
    let entries: Array<import('node:fs').Dirent> = [];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const ent of entries) {
      const abs = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === '.git' || ent.name === 'node_modules') continue;
        await walk(abs);
      } else if (ent.isFile() && ent.name.toLowerCase().endsWith('.md')) {
        const title = path.basename(ent.name, '.md');
        const rel = path.relative(notesRoot, abs).replace(/\\/g, '/');
        out.push({ title, absPath: abs, relPathFromRoot: rel });
      }
    }
  }

  await walk(notesRoot);
  return out;
}

export function normalizeTitle(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replace(/\.md$/i, '')
    .replace(/[\s_]+/g, ' ')
    .replace(/[^a-z0-9\u4e00-\u9fff ]+/g, '')
    .trim();
}

export function findBestMatch(index: NoteIndexEntry[], candidate: string): NoteIndexEntry | undefined {
  const c = normalizeTitle(candidate);
  if (!c) return undefined;

  // exact
  for (const e of index) {
    if (normalizeTitle(e.title) === c) return e;
  }

  // contains (cheap fuzzy)
  const hits = index
    .map((e) => ({ e, t: normalizeTitle(e.title) }))
    .filter((x) => x.t && (x.t.includes(c) || c.includes(x.t)))
    .sort((a, b) => a.t.length - b.t.length);

  return hits[0]?.e;
}
