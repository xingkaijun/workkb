import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { TextExtractionResult } from './types';

// ESBuild external: 运行时从 node_modules 加载
// eslint-disable-next-line @typescript-eslint/no-var-requires
const mammothMod = require('mammoth');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const pdfParseMod = require('pdf-parse');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const WordExtractorMod = require('word-extractor');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const XLSX = require('xlsx');

// CJS/ESM 兼容
const mammoth = mammothMod?.default ?? mammothMod;
// pdf-parse v2: 使用 PDFParse 类
const PDFParse = pdfParseMod?.PDFParse ?? pdfParseMod?.default?.PDFParse;
// word-extractor: CJS default
const WordExtractor = WordExtractorMod?.default ?? WordExtractorMod;

function normalizeText(input: string): string {
  return input.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** 从 Excel 工作簿中提取所有 sheet 的文本内容 */
function extractExcelText(buf: Buffer): string {
  const workbook = XLSX.read(buf, { type: 'buffer' });
  const parts: string[] = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    parts.push(`=== Sheet: ${sheetName} ===`);

    // 将 sheet 转为二维数组，逐行拼为 TSV 风格文本
    const rows: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
    for (const row of rows) {
      const line = row.map((cell: any) => String(cell ?? '')).join('\t');
      if (line.trim()) parts.push(line);
    }

    parts.push(''); // sheet 间空行
  }

  return normalizeText(parts.join('\n'));
}

export async function extractTextFromFile(filePath: string): Promise<TextExtractionResult> {
  const ext = path.extname(filePath).toLowerCase();
  console.log(`[extractText] 开始提取: ${filePath} (类型: ${ext})`);

  try {
    // ── .docx: mammoth ──
    if (ext === '.docx') {
      console.log('[extractText] 使用 mammoth 提取 .docx ...');
      const buf = await fs.readFile(filePath);
      const result = await mammoth.extractRawText({ buffer: buf });
      const text = normalizeText(result.value || '');
      console.log(`[extractText] .docx 提取完成, 长度: ${text.length}`);
      if (!text) return { kind: 'error', text: '', error: 'Word (.docx) 提取内容为空' };
      return { kind: 'ok', text };
    }

    // ── .doc (Word 97-2003): word-extractor ──
    if (ext === '.doc') {
      console.log('[extractText] 使用 word-extractor 提取 .doc ...');
      const extractor = new WordExtractor();
      const doc = await extractor.extract(filePath);
      const text = normalizeText(doc.getBody() || '');
      console.log(`[extractText] .doc 提取完成, 长度: ${text.length}`);
      if (!text) return { kind: 'error', text: '', error: 'Word (.doc) 提取内容为空' };
      return { kind: 'ok', text };
    }

    // ── .pdf: pdf-parse v2 ──
    if (ext === '.pdf') {
      console.log('[extractText] 使用 pdf-parse v2 提取 PDF...');
      const buf = await fs.readFile(filePath);
      const parser = new PDFParse({ data: buf });
      try {
        const result = await parser.getText();
        const text = normalizeText(result.text || '');
        console.log(`[extractText] PDF 提取完成, 长度: ${text.length}`);
        if (!text) return { kind: 'error', text: '', error: 'PDF 提取内容为空' };
        return { kind: 'ok', text };
      } finally {
        await parser.destroy().catch(() => { });
      }
    }

    // ── Excel: .xls / .xlsx / .csv ──
    if (['.xls', '.xlsx', '.csv'].includes(ext)) {
      console.log(`[extractText] 使用 SheetJS 提取 Excel (${ext})...`);
      const buf = await fs.readFile(filePath);
      const text = extractExcelText(buf);
      console.log(`[extractText] Excel 提取完成, 长度: ${text.length}`);
      if (!text) return { kind: 'error', text: '', error: `Excel (${ext}) 提取内容为空` };
      return { kind: 'ok', text };
    }

    // ── 图片等二进制文件不应读取文本 ──
    if (['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp', '.svg', '.tiff'].includes(ext)) {
      console.log('[extractText] 图片文件, 跳过文本提取');
      return { kind: 'ok', text: '这是一个图片文件，无法提取纯文本内容。' };
    }

    // ── fallback: best-effort as utf8 (works for .txt/.md) ──
    console.log('[extractText] 使用 UTF-8 直接读取...');
    const raw = await fs.readFile(filePath, 'utf8');
    const text = normalizeText(raw);
    console.log(`[extractText] 文本读取完成, 长度: ${text.length}`);
    return { kind: 'ok', text };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown extraction error';
    console.error(`[extractText] 提取失败 ${filePath}:`, error);
    return { kind: 'error', text: '', error: message };
  }
}
