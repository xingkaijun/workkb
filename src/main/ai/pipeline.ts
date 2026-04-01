import path from 'node:path';
import { promises as fs } from 'node:fs';
import type { AiNoteMetadata, AiProgressEvent, AppSettings, DropItem } from '../types';
import { extractTextFromFile } from './extractText';
import { buildNotesIndex, findBestMatch } from './notesIndex';
import { appendToExistingNote, writeNewNote } from './markdown';
import { buildMetadataPrompt, buildTextOnlyPrompt, buildBatchPrompt, fallbackMetadata } from './prompt';
import { callOpenAiJson, callOpenAiJsonStreaming } from './openaiClient';
import { getRulePath } from '../rulesDir';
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

function normalizeMetadata(meta: Partial<AiNoteMetadata> | undefined, fallbackTitle: string): AiNoteMetadata {
  const title = typeof meta?.title === 'string' && meta.title.trim() ? meta.title.trim() : fallbackTitle;
  return {
    title,
    summary: typeof meta?.summary === 'string' ? meta.summary : '',
    tags: Array.isArray(meta?.tags) ? meta!.tags.filter((x) => typeof x === 'string') : [],
    fixed_fields: typeof meta?.fixed_fields === 'object' && meta?.fixed_fields ? (meta.fixed_fields as any) : {},
    suggested_links: Array.isArray(meta?.suggested_links)
      ? meta!.suggested_links.filter((x) => typeof x === 'string')
      : []
  };
}

/** 从 notesRoot/_rules/ 目录读取指定的行为规则文件（如 保函.md、规范.md 等） */
async function readRuleFile(notesRoot: string, ruleFile?: string): Promise<string> {
  if (!ruleFile) return '';
  try {
    const rulePath = getRulePath(notesRoot, ruleFile);
    const content = await fs.readFile(rulePath, 'utf8');
    const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
    if (match) {
      return match[2].trim();
    }
    return content.trim();
  } catch {
    return '';
  }
}

/** Copy attachment file to attachments/YYYY-MM-DD/ under notesRoot, return relative path */
async function archiveAttachment(sourcePath: string, notesRoot: string): Promise<string> {
  const now = new Date();
  const dateDir = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const attachDir = path.join(notesRoot, 'attachments', dateDir);
  await fs.mkdir(attachDir, { recursive: true });

  const baseName = path.basename(sourcePath);
  let targetPath = path.join(attachDir, baseName);

  // Handle duplicate filenames
  try {
    await fs.access(targetPath);
    const ext = path.extname(baseName);
    const stem = path.basename(baseName, ext);
    targetPath = path.join(attachDir, `${stem}-${Date.now()}${ext}`);
  } catch {
    // Not exists, use original name
  }

  await fs.copyFile(sourcePath, targetPath);
  // Return relative path from notesRoot for Obsidian compatibility
  return path.relative(notesRoot, targetPath).replace(/\\/g, '/');
}

export async function processAiToMd(params: {
  item: DropItem;
  settings: AppSettings;
  onProgress: (ev: AiProgressEvent) => void;
  userDescription?: string;
  appendTarget?: string;
}): Promise<{ ok: true; notePath: string } | { ok: false; error: string }> {
  const { item, settings, onProgress, userDescription, appendTarget } = params;
  if (!settings.aiToMd.enabled) return { ok: false, error: 'AI→MD is disabled' };
  if (!settings.aiToMd.notesRoot) return { ok: false, error: 'notesRoot is empty' };

  // Archive attachment
  let attachmentRelPath: string | undefined;
  try {
    attachmentRelPath = await archiveAttachment(item.sourcePath, settings.aiToMd.notesRoot);
  } catch {
    // Non-fatal: continue without attachment archival
  }

  onProgress({
    itemId: item.id,
    stage: 'extracting',
    message: `正在提取文件内容 (${item.ext.replace('.', '').toUpperCase()})…`
  });
  const extracted = await extractTextFromFile(item.sourcePath);
  const text = extracted.text || '';

  onProgress({ itemId: item.id, stage: 'ai_processing', message: '正在调用 AI 生成摘要和元数据…' });

  // 读取用户选中的行为规则文件
  const ruleContent = await readRuleFile(settings.aiToMd.notesRoot, settings.aiToMd.ruleFile);

  // 当图片 OCR 结果不足时，尝试以 base64 传入多模态模型
  let imageBase64: string | undefined;
  if (extracted.requiresVision) {
    try {
      const imgBuf = await fs.readFile(item.sourcePath);
      const ext = item.ext.toLowerCase().replace('.', '');
      const mime = ext === 'jpg' ? 'jpeg' : ext;
      imageBase64 = `data:image/${mime};base64,${imgBuf.toString('base64')}`;
    } catch {
      // 读取失败则仅使用 OCR 文本
    }
  }

  let metadata: AiNoteMetadata;
  const prompt = buildMetadataPrompt({
    item,
    extractedText: extracted.kind === 'ok' ? text : `[[EXTRACTION_ERROR]] ${extracted.error || 'unknown'}`,
    maxChars: settings.aiToMd.maxCharsForAi,
    notesCategory: settings.aiToMd.notesCategory,
    userDescription,
    ruleContent,
    imageBase64
  });

  // 根据 streaming 设置选择调用方式
  if (settings.aiToMd.streaming) {
    onProgress({ itemId: item.id, stage: 'ai_streaming', message: 'AI 流式输出中…' });
    const aiRes = await callOpenAiJsonStreaming<AiNoteMetadata>(settings.aiToMd.openai, {
      messages: prompt,
      onChunk: (partial) => {
        onProgress({ itemId: item.id, stage: 'ai_streaming', message: 'AI 流式输出中…', partialText: partial });
      }
    });
    if (!aiRes.ok) {
      metadata = fallbackMetadata(item.name || 'Untitled', `AI request failed: ${aiRes.error}`);
    } else {
      metadata = normalizeMetadata(aiRes.data, item.name || 'Untitled');
    }
  } else {
    const aiRes = await callOpenAiJson<AiNoteMetadata>(settings.aiToMd.openai, { messages: prompt });
    if (!aiRes.ok) {
      metadata = fallbackMetadata(item.name || 'Untitled', `AI request failed: ${aiRes.error}`);
    } else {
      metadata = normalizeMetadata(aiRes.data, item.name || 'Untitled');
    }
  }

  onProgress({ itemId: item.id, stage: 'indexing_notes', message: '正在索引已有笔记，匹配相关链接…' });
  const index = await buildNotesIndex(settings.aiToMd.notesRoot);
  const related = pickRelated(index, metadata.suggested_links);

  onProgress({ itemId: item.id, stage: 'writing_note', message: '正在生成 Markdown 笔记并写入文件…' });

  // If appendTarget is specified, append to that specific note
  if (appendTarget) {
    const appended = await appendToExistingNote({
      notesRoot: settings.aiToMd.notesRoot,
      notesIndex: index,
      metadata,
      sourceFiles: [{ name: `${item.name}${item.ext}`, attachmentPath: attachmentRelPath }],
      extractedText: text,
      related,
      userDescription,
      targetNotePath: appendTarget
    });
    if (appended.ok && appended.notePath) {
      onProgress({ itemId: item.id, stage: 'done', notePath: appended.notePath, message: '处理完成' });
      return { ok: true, notePath: appended.notePath };
    }
  }

  // Default: create new note
  const created = await writeNewNote({
    notesRoot: settings.aiToMd.notesRoot,
    notesCategory: settings.aiToMd.notesCategory,
    metadata,
    sourceFiles: [{ name: `${item.name}${item.ext}`, attachmentPath: attachmentRelPath }],
    extractedText: text,
    related,
    userDescription
  });

  if (!created.ok || !created.notePath) {
    onProgress({
      itemId: item.id,
      stage: 'error',
      error: created.error || 'Failed to write note',
      message: '写入失败'
    });
    return { ok: false, error: created.error || 'Failed to write note' };
  }

  onProgress({ itemId: item.id, stage: 'done', notePath: created.notePath, message: '处理完成' });
  return { ok: true, notePath: created.notePath };
}

/** Process text-only input (no file) into a markdown note */
export async function processTextOnlyToMd(params: {
  text: string;
  settings: AppSettings;
  onProgress: (ev: AiProgressEvent) => void;
  appendTarget?: string;
}): Promise<{ ok: true; notePath: string } | { ok: false; error: string }> {
  const { text, settings, onProgress, appendTarget } = params;
  if (!settings.aiToMd.notesRoot) return { ok: false, error: 'notesRoot is empty' };

  onProgress({ itemId: 'text', stage: 'ai_processing', message: '正在调用 AI 生成摘要和元数据…' });

  // 读取用户选中的行为规则文件
  const ruleContent = await readRuleFile(settings.aiToMd.notesRoot, settings.aiToMd.ruleFile);

  let metadata: AiNoteMetadata;
  const prompt = buildTextOnlyPrompt({
    text,
    maxChars: settings.aiToMd.maxCharsForAi,
    notesCategory: settings.aiToMd.notesCategory,
    ruleContent
  });

  const aiRes = await callOpenAiJson<AiNoteMetadata>(settings.aiToMd.openai, { messages: prompt });
  if (!aiRes.ok) {
    metadata = fallbackMetadata('Untitled', `AI request failed: ${aiRes.error}`);
  } else {
    metadata = normalizeMetadata(aiRes.data, 'Untitled');
  }

  onProgress({ itemId: 'text', stage: 'indexing_notes', message: '正在索引已有笔记，匹配相关链接…' });
  const index = await buildNotesIndex(settings.aiToMd.notesRoot);
  const related = pickRelated(index, metadata.suggested_links);

  onProgress({ itemId: 'text', stage: 'writing_note', message: '正在生成 Markdown 笔记并写入文件…' });

  if (appendTarget) {
    const appended = await appendToExistingNote({
      notesRoot: settings.aiToMd.notesRoot,
      notesIndex: index,
      metadata,
      sourceFiles: [],
      extractedText: text,
      related,
      userDescription: text,
      targetNotePath: appendTarget
    });
    if (appended.ok && appended.notePath) {
      onProgress({ itemId: 'text', stage: 'done', notePath: appended.notePath, message: '处理完成' });
      return { ok: true, notePath: appended.notePath };
    }
  }

  const created = await writeNewNote({
    notesRoot: settings.aiToMd.notesRoot,
    notesCategory: settings.aiToMd.notesCategory,
    metadata,
    sourceFiles: [],
    extractedText: text,
    related,
    userDescription: text
  });

  if (!created.ok || !created.notePath) {
    onProgress({ itemId: 'text', stage: 'error', error: created.error || 'Failed to write note', message: '写入失败' });
    return { ok: false, error: created.error || 'Failed to write note' };
  }

  onProgress({ itemId: 'text', stage: 'done', notePath: created.notePath, message: '处理完成' });
  return { ok: true, notePath: created.notePath };
}

/** Process multiple files into a single markdown note */
export async function processBatchToMd(params: {
  items: DropItem[];
  settings: AppSettings;
  onProgress: (ev: AiProgressEvent) => void;
  userDescription?: string;
  appendTarget?: string;
}): Promise<{ ok: true; notePath: string } | { ok: false; error: string }> {
  const { items, settings, onProgress, userDescription, appendTarget } = params;
  if (!settings.aiToMd.enabled) return { ok: false, error: 'AI→MD is disabled' };
  if (!settings.aiToMd.notesRoot) return { ok: false, error: 'notesRoot is empty' };

  const batchId = 'batch-' + Date.now();
  const sourceFiles: { name: string; attachmentPath?: string }[] = [];
  const extractedTexts: string[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const progressText = `正在处理批量文件 (${i + 1}/${items.length}): ${item.name}…`;
    onProgress({ itemId: batchId, stage: 'extracting', message: progressText });

    // Archive attachment
    let attachmentRelPath: string | undefined;
    try {
      attachmentRelPath = await archiveAttachment(item.sourcePath, settings.aiToMd.notesRoot);
    } catch {
      // ignore
    }
    sourceFiles.push({ name: `${item.name}${item.ext}`, attachmentPath: attachmentRelPath });

    // Extract text
    const extracted = await extractTextFromFile(item.sourcePath);
    if (extracted.kind === 'ok') {
      extractedTexts.push(`--- File: ${item.name}${item.ext} ---\n${extracted.text}`);
    } else {
      extractedTexts.push(`--- File: ${item.name}${item.ext} (Extraction Error) ---\n${extracted.error || 'unknown'}`);
    }
  }

  const combinedText = extractedTexts.join('\n\n');

  onProgress({ itemId: batchId, stage: 'ai_processing', message: '正在调用 AI 对批量文件生成摘要和元数据…' });

  const ruleContent = await readRuleFile(settings.aiToMd.notesRoot, settings.aiToMd.ruleFile);

  let metadata: AiNoteMetadata;
  const prompt = buildMetadataPrompt({
    item: items[0], // Use the first item as reference for basic info
    extractedText: combinedText,
    maxChars: settings.aiToMd.maxCharsForAi,
    notesCategory: settings.aiToMd.notesCategory,
    userDescription,
    ruleContent
  });

  const aiRes = await callOpenAiJson<AiNoteMetadata>(settings.aiToMd.openai, { messages: prompt });
  if (!aiRes.ok) {
    metadata = fallbackMetadata('Batch Upload', `AI request failed: ${aiRes.error}`);
  } else {
    metadata = normalizeMetadata(aiRes.data, 'Batch Upload');
  }

  onProgress({ itemId: batchId, stage: 'indexing_notes', message: '正在索引已有笔记，匹配相关链接…' });
  const index = await buildNotesIndex(settings.aiToMd.notesRoot);
  const related = pickRelated(index, metadata.suggested_links);

  onProgress({ itemId: batchId, stage: 'writing_note', message: '正在生成 Markdown 笔记并写入文件…' });

  if (appendTarget) {
    const appended = await appendToExistingNote({
      notesRoot: settings.aiToMd.notesRoot,
      notesIndex: index,
      metadata,
      sourceFiles,
      extractedText: combinedText,
      related,
      userDescription,
      targetNotePath: appendTarget
    });
    if (appended.ok && appended.notePath) {
      onProgress({ itemId: batchId, stage: 'done', notePath: appended.notePath, message: '处理完成' });
      return { ok: true, notePath: appended.notePath };
    }
  }

  const created = await writeNewNote({
    notesRoot: settings.aiToMd.notesRoot,
    notesCategory: settings.aiToMd.notesCategory,
    metadata,
    sourceFiles,
    extractedText: combinedText,
    related,
    userDescription
  });

  if (!created.ok || !created.notePath) {
    onProgress({
      itemId: batchId,
      stage: 'error',
      error: created.error || 'Failed to write note',
      message: '写入失败'
    });
    return { ok: false, error: created.error || 'Failed to write note' };
  }

  onProgress({ itemId: batchId, stage: 'done', notePath: created.notePath, message: '处理完成' });
  return { ok: true, notePath: created.notePath };
}

/** 预览模式：只调用 AI 获取正文（summary），不写入文件 */
export async function previewAiBody(params: {
  items?: DropItem[];
  text?: string;
  settings: AppSettings;
  userDescription?: string;
}): Promise<{ ok: true; body: string } | { ok: false; error: string }> {
  const { items, text, settings, userDescription } = params;
  if (!settings.aiToMd.notesRoot) return { ok: false, error: 'notesRoot is empty' };

  const ruleContent = await readRuleFile(settings.aiToMd.notesRoot, settings.aiToMd.ruleFile);

  let prompt;
  if (items && items.length > 0) {
    // 批量文件模式
    const extractedItems: { item: DropItem; extractedText: string }[] = [];
    for (const item of items) {
      const extracted = await extractTextFromFile(item.sourcePath);
      extractedItems.push({
        item,
        extractedText: extracted.kind === 'ok' ? (extracted.text || '') : `[[EXTRACTION_ERROR]] ${extracted.error || 'unknown'}`
      });
    }
    prompt = buildBatchPrompt({
      items: extractedItems,
      maxChars: Math.floor(settings.aiToMd.maxCharsForAi / items.length) || 2000,
      notesCategory: settings.aiToMd.notesCategory,
      userDescription,
      ruleContent
    });
  } else if (text) {
    // 纯文本模式
    prompt = buildTextOnlyPrompt({
      text,
      maxChars: settings.aiToMd.maxCharsForAi,
      notesCategory: settings.aiToMd.notesCategory,
      ruleContent
    });
  } else {
    return { ok: false, error: '无输入内容' };
  }

  const aiRes = await callOpenAiJson<AiNoteMetadata>(settings.aiToMd.openai, { messages: prompt });
  if (!aiRes.ok) return { ok: false, error: aiRes.error };

  let dummyTitle = 'Untitled';
  if (items && items.length === 1) dummyTitle = items[0].name || dummyTitle;
  else if (items && items.length > 1) dummyTitle = 'Batch Items';

  const metadata = normalizeMetadata(aiRes.data, dummyTitle);
  return { ok: true, body: metadata.summary };
}

/** 仅执行 AI 调用返回 metadata，不写入文件（用于编辑确认流程） */
export async function generateMetadataOnly(params: {
  items?: DropItem[];
  text?: string;
  settings: AppSettings;
  userDescription?: string;
  onProgress: (ev: AiProgressEvent) => void;
}): Promise<
  | { ok: true; metadata: AiNoteMetadata; related: NoteIndexEntry[]; attachmentPaths: string[] }
  | { ok: false; error: string }
> {
  const { items, text, settings, userDescription, onProgress } = params;
  if (!settings.aiToMd.notesRoot) return { ok: false, error: 'notesRoot is empty' };

  const progressId = items && items.length > 0 ? items[0].id : 'text';
  const ruleContent = await readRuleFile(settings.aiToMd.notesRoot, settings.aiToMd.ruleFile);
  const attachmentPaths: string[] = [];

  let prompt;
  if (items && items.length > 0) {
    // 归档附件
    for (const item of items) {
      try {
        const relPath = await archiveAttachment(item.sourcePath, settings.aiToMd.notesRoot);
        attachmentPaths.push(relPath);
      } catch {
        attachmentPaths.push('');
      }
    }

    onProgress({ itemId: progressId, stage: 'extracting', message: '正在提取文件内容…' });
    if (items.length === 1) {
      const item = items[0];
      const extracted = await extractTextFromFile(item.sourcePath);
      const extractedText = extracted.kind === 'ok' ? (extracted.text || '') : `[[EXTRACTION_ERROR]] ${extracted.error || 'unknown'}`;

      // 多模态支持
      let imageBase64: string | undefined;
      if (extracted.requiresVision) {
        try {
          const imgBuf = await fs.readFile(item.sourcePath);
          const ext = item.ext.toLowerCase().replace('.', '');
          const mime = ext === 'jpg' ? 'jpeg' : ext;
          imageBase64 = `data:image/${mime};base64,${imgBuf.toString('base64')}`;
        } catch { /* ignore */ }
      }

      prompt = buildMetadataPrompt({
        item,
        extractedText,
        maxChars: settings.aiToMd.maxCharsForAi,
        notesCategory: settings.aiToMd.notesCategory,
        userDescription,
        ruleContent,
        imageBase64
      });
    } else {
      // 批量
      const extractedItems: { item: DropItem; extractedText: string }[] = [];
      for (const item of items) {
        const extracted = await extractTextFromFile(item.sourcePath);
        extractedItems.push({
          item,
          extractedText: extracted.kind === 'ok' ? (extracted.text || '') : `[[EXTRACTION_ERROR]] ${extracted.error || 'unknown'}`
        });
      }
      prompt = buildBatchPrompt({
        items: extractedItems,
        maxChars: Math.floor(settings.aiToMd.maxCharsForAi / items.length) || 2000,
        notesCategory: settings.aiToMd.notesCategory,
        userDescription,
        ruleContent
      });
    }
  } else if (text) {
    prompt = buildTextOnlyPrompt({
      text,
      maxChars: settings.aiToMd.maxCharsForAi,
      notesCategory: settings.aiToMd.notesCategory,
      ruleContent
    });
  } else {
    return { ok: false, error: '无输入内容' };
  }

  onProgress({ itemId: progressId, stage: 'ai_processing', message: '正在调用 AI 生成摘要和元数据…' });

  let metadata: AiNoteMetadata;
  if (settings.aiToMd.streaming) {
    onProgress({ itemId: progressId, stage: 'ai_streaming', message: 'AI 流式输出中…' });
    const aiRes = await callOpenAiJsonStreaming<AiNoteMetadata>(settings.aiToMd.openai, {
      messages: prompt,
      onChunk: (partial) => {
        onProgress({ itemId: progressId, stage: 'ai_streaming', message: 'AI 流式输出中…', partialText: partial });
      }
    });
    if (!aiRes.ok) {
      const fallbackTitle = items && items.length > 0 ? (items[0].name || 'Untitled') : 'Untitled';
      metadata = fallbackMetadata(fallbackTitle, `AI request failed: ${aiRes.error}`);
    } else {
      const fallbackTitle = items && items.length > 0 ? (items[0].name || 'Untitled') : 'Untitled';
      metadata = normalizeMetadata(aiRes.data, fallbackTitle);
    }
  } else {
    const aiRes = await callOpenAiJson<AiNoteMetadata>(settings.aiToMd.openai, { messages: prompt });
    if (!aiRes.ok) {
      const fallbackTitle = items && items.length > 0 ? (items[0].name || 'Untitled') : 'Untitled';
      metadata = fallbackMetadata(fallbackTitle, `AI request failed: ${aiRes.error}`);
    } else {
      const fallbackTitle = items && items.length > 0 ? (items[0].name || 'Untitled') : 'Untitled';
      metadata = normalizeMetadata(aiRes.data, fallbackTitle);
    }
  }

  onProgress({ itemId: progressId, stage: 'indexing_notes', message: '正在索引已有笔记…' });
  const index = await buildNotesIndex(settings.aiToMd.notesRoot);
  const related = pickRelated(index, metadata.suggested_links);

  return { ok: true, metadata, related, attachmentPaths };
}

/** 接收编辑后的 metadata 执行文件写入（编辑确认流程的第二步） */
export async function confirmAndWrite(params: {
  metadata: AiNoteMetadata;
  settings: AppSettings;
  items?: DropItem[];
  attachmentPaths?: string[];
  related: NoteIndexEntry[];
  userDescription?: string;
  appendTarget?: string;
}): Promise<{ ok: true; notePath: string } | { ok: false; error: string }> {
  const { metadata, settings, items, attachmentPaths, related, userDescription, appendTarget } = params;
  if (!settings.aiToMd.notesRoot) return { ok: false, error: 'notesRoot is empty' };

  const sourceFiles = (items || []).map((item, i) => ({
    name: `${item.name}${item.ext}`,
    attachmentPath: attachmentPaths?.[i]
  }));

  if (appendTarget) {
    const index = await buildNotesIndex(settings.aiToMd.notesRoot);
    const appended = await appendToExistingNote({
      notesRoot: settings.aiToMd.notesRoot,
      notesIndex: index,
      metadata,
      sourceFiles,
      extractedText: '',
      related,
      userDescription,
      targetNotePath: appendTarget
    });
    if (appended.ok && appended.notePath) {
      return { ok: true, notePath: appended.notePath };
    }
  }

  const created = await writeNewNote({
    notesRoot: settings.aiToMd.notesRoot,
    notesCategory: settings.aiToMd.notesCategory,
    metadata,
    sourceFiles,
    extractedText: '',
    related,
    userDescription
  });

  if (!created.ok || !created.notePath) {
    return { ok: false, error: created.error || 'Failed to write note' };
  }
  return { ok: true, notePath: created.notePath };
}
