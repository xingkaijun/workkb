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
// eslint-disable-next-line @typescript-eslint/no-var-requires
const Tesseract = require('tesseract.js');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { simpleParser } = require('mailparser');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const MsgReader = require('@kenjiuno/msgreader').default;

// CJS/ESM 兼容
const mammoth = mammothMod?.default ?? mammothMod;
// pdf-parse v2: 使用 PDFParse 类
const PDFParse = pdfParseMod?.PDFParse ?? pdfParseMod?.default?.PDFParse;
// word-extractor: CJS default
const WordExtractor = WordExtractorMod?.default ?? WordExtractorMod;

function normalizeText(input: string): string {
  return input
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function ocrPdfBuffer(buf: Buffer): Promise<string> {
  console.log('[extractText] PDF 文本为空，尝试 OCR...');
  try {
    const worker = await Tesseract.createWorker('eng+chi_sim');
    const { data } = await worker.recognize(buf);
    await worker.terminate();
    const text = normalizeText(data.text || '');
    console.log(`[extractText] OCR 完成, 长度: ${text.length}`);
    return text;
  } catch (ocrError) {
    console.error('[extractText] OCR 失败:', ocrError);
    return '';
  }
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

/** 将邮件元数据和正文格式化为易于 AI 理解的文本 */
function formatEmailText(meta: {
  from?: string;
  to?: string;
  cc?: string;
  date?: string;
  subject?: string;
  body: string;
}): string {
  const lines: string[] = [];
  lines.push('=== 邮件信息 ===');
  if (meta.from) lines.push(`发件人: ${meta.from}`);
  if (meta.to) lines.push(`收件人: ${meta.to}`);
  if (meta.cc) lines.push(`抄送: ${meta.cc}`);
  if (meta.date) lines.push(`日期: ${meta.date}`);
  if (meta.subject) lines.push(`主题: ${meta.subject}`);
  lines.push('=== 邮件正文 ===');
  lines.push(meta.body);
  return normalizeText(lines.join('\n'));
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

    // ── .pdf: pdf-parse v2 + OCR fallback ──
    if (ext === '.pdf') {
      console.log('[extractText] 使用 pdf-parse v2 提取 PDF...');
      const buf = await fs.readFile(filePath);
      const parser = new PDFParse({ data: buf });
      try {
        const result = await parser.getText();
        let text = normalizeText(result.text || '');
        console.log(`[extractText] PDF 提取完成, 长度: ${text.length}`);

        if (!text) {
          text = await ocrPdfBuffer(buf);
          if (!text) return { kind: 'error', text: '', error: 'PDF 为扫描件且 OCR 未识别到文本' };
        }

        return { kind: 'ok', text };
      } finally {
        await parser.destroy().catch(() => {});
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

    // ── 邮件: .eml (RFC 2822) ──
    if (ext === '.eml') {
      console.log('[extractText] 使用 mailparser 提取 .eml ...');
      const buf = await fs.readFile(filePath);
      const parsed = await simpleParser(buf);

      const from = parsed.from?.text || '';
      const to = parsed.to?.text || '';
      const cc = parsed.cc?.text || '';
      const date = parsed.date ? parsed.date.toISOString() : '';
      const subject = parsed.subject || '';
      const body = parsed.text || parsed.html?.replace(/<[^>]*>/g, ' ') || '';

      const text = formatEmailText({ from, to, cc, date, subject, body });
      console.log(`[extractText] .eml 提取完成, 长度: ${text.length}`);
      if (!text || text.length < 30) return { kind: 'error', text: '', error: '邮件内容为空' };
      return { kind: 'ok', text };
    }

    // ── 邮件: .msg (Outlook) ──
    if (ext === '.msg') {
      console.log('[extractText] 使用 msgreader 提取 .msg ...');
      const buf = await fs.readFile(filePath);
      const reader = new MsgReader(buf);
      const fileData = reader.getFileData();

      const from = fileData.senderName || fileData.senderEmail || '';
      const to = (fileData.recipients || []).map((r: any) => r.name || r.email).join(', ');
      const date = fileData.creationTime || fileData.lastModificationTime || '';
      const subject = fileData.subject || '';
      const body = fileData.body || '';

      const text = formatEmailText({ from, to, date, subject, body });
      console.log(`[extractText] .msg 提取完成, 长度: ${text.length}`);
      if (!text || text.length < 30) return { kind: 'error', text: '', error: 'Outlook 邮件内容为空' };
      return { kind: 'ok', text };
    }

    // ── 图片：OCR 提取文字，失败则标记需要多模态视觉 ──
    if (['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp', '.tiff'].includes(ext)) {
      console.log('[extractText] 图片文件, 尝试 OCR 识别...');
      try {
        const worker = await Tesseract.createWorker('eng+chi_sim');
        const { data } = await worker.recognize(filePath);
        await worker.terminate();
        const ocrText = normalizeText(data.text || '');
        console.log(`[extractText] 图片 OCR 完成, 长度: ${ocrText.length}`);
        if (ocrText.length > 20) {
          return { kind: 'ok', text: ocrText };
        }
      } catch (ocrErr) {
        console.error('[extractText] 图片 OCR 失败:', ocrErr);
      }
      // OCR 结果为空或失败，标记为需要多模态视觉处理
      console.log('[extractText] OCR 结果不足，标记 requiresVision');
      return { kind: 'ok', text: '（图片文件，OCR 未识别到有效文本）', requiresVision: true };
    }

    // ── SVG 作为文本直接读取 ──
    if (ext === '.svg') {
      console.log('[extractText] SVG 文件，直接读取文本内容...');
      const raw = await fs.readFile(filePath, 'utf8');
      return { kind: 'ok', text: normalizeText(raw) };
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
