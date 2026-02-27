import type { AiNoteMetadata, AiProgressEvent, AiStage } from '../types';

export type { AiNoteMetadata, AiProgressEvent, AiStage };

export type TextExtractionResult = {
  text: string;
  error?: string;
  kind: 'ok' | 'error';
};

export type NoteIndexEntry = {
  title: string; // filename without extension
  absPath: string;
  relPathFromRoot: string;
};

export type NoteWriteResult = {
  ok: boolean;
  notePath?: string;
  error?: string;
  mode: 'new' | 'append';
};
