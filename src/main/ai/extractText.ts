import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { TextExtractionResult } from './types';

// ESBuild external: 运行时从 node_modules 加载
// eslint-disable-next-line @typescript-eslint/no-var-requires
const mammothMod = require('mammoth');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const pdfParseMod = require('pdf-parse');

// CJS/ESM 兼容
const mammoth = mammothMod?.default ?? mammothMod;
// pdf-parse v2: 使用 PDFParse 类
const PDFParse = pdfParseMod?.PDFParse ?? pdfParseMod?.default?.PDFParse;

function normalizeText(input: string): string {
  return input.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export async function extractTextFromFile(filePath: string): Promise<TextExtractionResult> {
  const ext = path.extname(filePath).toLowerCase();
  console.log(`[extractText] 开始提取: ${filePath} (类型: ${ext})`);

  try {
    if (ext === '.docx' || ext === '.doc') {
      console.log('[extractText] 使用 mammoth 提取 Word 文档...');
      const buf = await fs.readFile(filePath);
      const result = await mammoth.extractRawText({ buffer: buf });
      const text = normalizeText(result.value || '');
      console.log(`[extractText] Word 提取完成, 内容长度: ${text.length}`);
      if (!text) return { kind: 'error', text: '', error: 'Word 提取内容为空' };
      return { kind: 'ok', text };
    }

    if (ext === '.pdf') {
      console.log('[extractText] 使用 pdf-parse v2 提取 PDF...');
      const buf = await fs.readFile(filePath);
      const parser = new PDFParse({ data: buf });
      try {
        const result = await parser.getText();
        const text = normalizeText(result.text || '');
        console.log(`[extractText] PDF 提取完成, 内容长度: ${text.length}`);
        if (!text) return { kind: 'error', text: '', error: 'PDF 提取内容为空' };
        return { kind: 'ok', text };
      } finally {
        await parser.destroy().catch(() => { });
      }
    }

    // 图片等二进制文件不应读取文本
    if (['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp', '.svg', '.tiff'].includes(ext)) {
      console.log('[extractText] 图片文件, 跳过文本提取');
      return { kind: 'ok', text: '这是一个图片文件，无法提取纯文本内容。' };
    }

    // fallback: best-effort as utf8 (works for .txt/.md)
    console.log('[extractText] 使用 UTF-8 直接读取...');
    const raw = await fs.readFile(filePath, 'utf8');
    const text = normalizeText(raw);
    console.log(`[extractText] 文本读取完成, 内容长度: ${text.length}`);
    return { kind: 'ok', text };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown extraction error';
    console.error(`[extractText] 提取失败 ${filePath}:`, error);
    return { kind: 'error', text: '', error: message };
  }
}
