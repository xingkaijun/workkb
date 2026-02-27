import { promises as fs } from 'node:fs';
import path from 'node:path';
import mammoth from 'mammoth';
import * as pdfParse from 'pdf-parse';
import type { TextExtractionResult } from './types';

function normalizeText(input: string): string {
  return input.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export async function extractTextFromFile(filePath: string): Promise<TextExtractionResult> {
  const ext = path.extname(filePath).toLowerCase();

  try {
    if (ext === '.docx') {
      const buf = await fs.readFile(filePath);
      const result = await mammoth.extractRawText({ buffer: buf });
      const text = normalizeText(result.value || '');
      if (!text) return { kind: 'error', text: '', error: 'DOCX extracted empty text' };
      return { kind: 'ok', text };
    }

    if (ext === '.pdf') {
      const buf = await fs.readFile(filePath);
      const result = await (pdfParse as any)(buf);
      const text = normalizeText(result.text || '');
      if (!text) return { kind: 'error', text: '', error: 'PDF extracted empty text' };
      return { kind: 'ok', text };
    }

    // fallback: best-effort as utf8 (works for .txt/.md)
    const raw = await fs.readFile(filePath, 'utf8');
    const text = normalizeText(raw);
    return { kind: 'ok', text };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown extraction error';
    return { kind: 'error', text: '', error: message };
  }
}
