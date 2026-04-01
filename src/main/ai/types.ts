import type { AiNoteMetadata, AiProgressEvent, AiStage } from '../types';

export type { AiNoteMetadata, AiProgressEvent, AiStage };

export type TextExtractionResult = {
  text: string;
  error?: string;
  kind: 'ok' | 'error';
  /** 当图片 OCR 结果为空时为 true，提示 pipeline 走多模态视觉路径 */
  requiresVision?: boolean;
};

export type NoteIndexEntry = {
  title: string; // filename without extension
  absPath: string;
  relPathFromRoot: string;
  tags?: string[];
  created?: string;
  summary?: string;
  sourceFiles?: string[];
};

export type NoteWriteResult = {
  ok: boolean;
  notePath?: string;
  error?: string;
  mode: 'new' | 'append';
};
