import type { AiNoteMetadata, AiProgressEvent, AppSettings, DropItem } from '../types';
import { extractTextFromFile } from './extractText';
import { buildNotesIndex, findBestMatch } from './notesIndex';
import { appendToExistingNote, writeNewNote } from './markdown';
import { buildMetadataPrompt, fallbackMetadata } from './prompt';
import { callOpenAiJson } from './openaiClient';
import type { NoteIndexEntry } from './types';

function pickRelated(index: NoteIndexEntry[], suggested: string[]): NoteIndexEntry[] {
  const out: NoteIndexEntry[] = [];
  for (const s of suggested) {
    const hit = findBestMatch(index, s);
    if (hit && !out.find((x) => x.absPath === hit.absPath)) out.push(hit);
    if (out.length >= 10) break;
  }
  return out;
}

function normalizeMetadata(meta: Partial<AiNoteMetadata> | undefined, item: DropItem): AiNoteMetadata {
  const title = typeof meta?.title === 'string' && meta.title.trim() ? meta.title.trim() : item.name || 'Untitled';
  return {
    title,
    summary: typeof meta?.summary === 'string' ? meta.summary : '',
    tags: Array.isArray(meta?.tags) ? meta!.tags.filter((x) => typeof x === 'string') : [],
    fixed_fields: typeof meta?.fixed_fields === 'object' && meta?.fixed_fields ? (meta.fixed_fields as any) : {},
    suggested_links: Array.isArray(meta?.suggested_links) ? meta!.suggested_links.filter((x) => typeof x === 'string') : []
  };
}

export async function processAiToMd(params: {
  item: DropItem;
  settings: AppSettings;
  onProgress: (ev: AiProgressEvent) => void;
}): Promise<{ ok: true; notePath: string } | { ok: false; error: string }> {
  const { item, settings, onProgress } = params;
  if (!settings.aiToMd.enabled) return { ok: false, error: 'AI→MD is disabled' };
  if (!settings.aiToMd.notesRoot) return { ok: false, error: 'notesRoot is empty' };

  onProgress({ itemId: item.id, stage: 'extracting' });
  const extracted = await extractTextFromFile(item.sourcePath);
  const text = extracted.text || '';

  onProgress({ itemId: item.id, stage: 'ai_processing' });

  let metadata: AiNoteMetadata;
  const prompt = buildMetadataPrompt({
    item,
    extractedText: extracted.kind === 'ok' ? text : `[[EXTRACTION_ERROR]] ${extracted.error || 'unknown'}`,
    maxChars: settings.aiToMd.maxCharsForAi,
    notesCategory: settings.aiToMd.notesCategory
  });

  const aiRes = await callOpenAiJson<AiNoteMetadata>(settings.aiToMd.openai, { messages: prompt });
  if (!aiRes.ok) {
    metadata = fallbackMetadata(item, `AI request failed: ${aiRes.error}`);
  } else {
    metadata = normalizeMetadata(aiRes.data, item);
  }

  onProgress({ itemId: item.id, stage: 'indexing_notes' });
  const index = await buildNotesIndex(settings.aiToMd.notesRoot);
  const related = pickRelated(index, metadata.suggested_links);

  onProgress({ itemId: item.id, stage: 'writing_note' });

  const appendMode = settings.aiToMd.appendMode;
  if (appendMode === 'append-existing') {
    const appended = await appendToExistingNote({
      notesRoot: settings.aiToMd.notesRoot,
      notesIndex: index,
      metadata,
      item,
      extractedText: text,
      related
    });
    if (appended.ok && appended.notePath) {
      onProgress({ itemId: item.id, stage: 'done', notePath: appended.notePath });
      return { ok: true, notePath: appended.notePath };
    }
  }

  const created = await writeNewNote({
    notesRoot: settings.aiToMd.notesRoot,
    notesCategory: settings.aiToMd.notesCategory,
    metadata,
    item,
    extractedText: text,
    related
  });

  if (!created.ok || !created.notePath) {
    onProgress({ itemId: item.id, stage: 'error', error: created.error || 'Failed to write note' });
    return { ok: false, error: created.error || 'Failed to write note' };
  }

  onProgress({ itemId: item.id, stage: 'done', notePath: created.notePath });
  return { ok: true, notePath: created.notePath };
}
