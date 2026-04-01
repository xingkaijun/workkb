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
      if (ent.isDirectory()) {
        if (ent.name === '.git' || ent.name === 'node_modules') continue;
        await walk(path.join(dir, ent.name));
      } else if (ent.isFile() && ent.name.toLowerCase().endsWith('.md')) {
        const abs = path.join(dir, ent.name);
        const title = path.basename(ent.name, '.md');
        const rel = path.relative(notesRoot, abs).replace(/\\/g, '/');
        
        let tags: string[] = [];
        let created = '';
        let summary = '';
        let sourceFiles: string[] = [];

        try {
          // Read up to 2KB to parse frontmatter safely without loading huge files into memory
          const fd = await fs.open(abs, 'r');
          const buffer = Buffer.alloc(2048);
          const { bytesRead } = await fd.read(buffer, 0, 2048, 0);
          await fd.close();
          const head = buffer.toString('utf8', 0, bytesRead);

          if (head.startsWith('---')) {
            const lines = head.split('\n');
            let inFrontmatter = true;
            for (let i = 1; i < lines.length; i++) {
              const line = lines[i].trim();
              if (line === '---') {
                inFrontmatter = false;
                break;
              }
              if (inFrontmatter) {
                if (line.startsWith('tags:')) {
                  // e.g. tags: [a, b]
                  const m = line.match(/\[(.*?)\]/);
                  if (m) tags = m[1].split(',').map(s => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
                } else if (line.startsWith('created:')) {
                  created = line.replace('created:', '').trim().replace(/^['"]|['"]$/g, '');
                } else if (line.startsWith('summary:')) {
                  // Simple single-line extract. For multi-line we might need a real yaml parser
                  // but full summary often is just the rest of the text. Let's try simple match.
                  summary = line.replace('summary:', '').trim().replace(/^['"]|['"]$/g, '');
                } else if (line.startsWith('source_file:')) {
                   const sf = line.replace('source_file:', '').trim().replace(/^['"]|['"]$/g, '');
                   if (sf) sourceFiles.push(sf);
                }
              }
            }
          }
        } catch {
          // Ignore parse errors
        }

        out.push({ title, absPath: abs, relPathFromRoot: rel, tags, created, summary, sourceFiles });
      }
    }
  }

  await walk(notesRoot);
  return out;
}

export async function deleteNote(absPath: string): Promise<void> {
  await fs.unlink(absPath);
}

export async function moveNote(absPath: string, newDir: string): Promise<string> {
  const fileName = path.basename(absPath);
  const newPath = path.join(newDir, fileName);
  await fs.mkdir(newDir, { recursive: true });
  await fs.rename(absPath, newPath);
  return newPath;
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
