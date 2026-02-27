import { promises as fs } from 'node:fs';
import path from 'node:path';
import mammoth from 'mammoth';
import * as pdfParseOrig from 'pdf-parse';
import type { TextExtractionResult } from './types';

// ESBuild interop handle
const pdfParse = pdfParseOrig && (pdfParseOrig as any).default ? (pdfParseOrig as any).default : pdfParseOrig;

function normalizeText(input: string): string {
  return input.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export async function extractTextFromFile(filePath: string): Promise<TextExtractionResult> {
  const ext = path.extname(filePath).toLowerCase();

  try {
    if (ext === '.docx' || ext === '.doc') {
      const buf = await fs.readFile(filePath);
      const m = mammoth && (mammoth as any).default ? (mammoth as any).default : mammoth;
      const result = await m.extractRawText({ buffer: buf });
      const text = normalizeText(result.value || '');
      if (!text) return { kind: 'error', text: '', error: 'Word 提取内容为空' };
      return { kind: 'ok', text };
    }

    if (ext === '.pdf') {
      const buf = await fs.readFile(filePath);
      const result = await pdfParse(buf);
      const text = normalizeText(result.text || '');
      if (!text) return { kind: 'error', text: '', error: 'PDF 提取内容为空' };
      return { kind: 'ok', text };
    }

    // 图片等二进制文件不应读取文本
    if (['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp', '.svg', '.tiff'].includes(ext)) {
      return { kind: 'ok', text: '这是一个图片文件，无法提取纯文本内容。' };
    }

    // fallback: best-effort as utf8 (works for .txt/.md)
    const raw = await fs.readFile(filePath, 'utf8');
    const text = normalizeText(raw);
    return { kind: 'ok', text };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown extraction error';
    console.error(`[extractText] Failed on ${filePath}:`, error);
    return { kind: 'error', text: '', error: message };
  }
}
