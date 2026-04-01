/// <reference types="vite/client" />

import type { AiProgressEvent, AppSettings, DropItem, DropResult } from '../../main/types';

type ApiResponse<T> = {
  ok: boolean;
  data?: T;
  error?: string;
};

interface WorkkbApi {
  pickFiles(): Promise<ApiResponse<string[]>>;
  pickDestination(): Promise<ApiResponse<string>>;
  toItems(filePaths: string[]): Promise<ApiResponse<DropItem[]>>;
  loadSettings(): Promise<ApiResponse<AppSettings>>;
  saveSettings(settings: AppSettings): Promise<ApiResponse<AppSettings>>;
  runDrop(items: DropItem[], settings: AppSettings): Promise<ApiResponse<DropResult[]>>;
  getPathForFile(file: File): string;
  generateMetadata(
    items: DropItem[] | undefined,
    text: string | undefined,
    settings: AppSettings,
    userDescription?: string
  ): Promise<ApiResponse<any>>;
  confirmWrite(
    metadata: any,
    settings: AppSettings,
    related: any[],
    items?: DropItem[],
    attachmentPaths?: string[],
    userDescription?: string,
    appendTarget?: string
  ): Promise<ApiResponse<{ notePath: string }>>;
  processAi(
    item: DropItem,
    settings: AppSettings,
    userDescription?: string,
    appendTarget?: string
  ): Promise<ApiResponse<{ notePath: string }>>;
  processTextOnly(
    text: string,
    settings: AppSettings,
    appendTarget?: string
  ): Promise<ApiResponse<{ notePath: string }>>;
  processBatch(
    items: DropItem[],
    settings: AppSettings,
    userDescription?: string,
    appendTarget?: string
  ): Promise<ApiResponse<{ notePath: string }>>;
  searchNotes(query: string, notesRoot: string): Promise<ApiResponse<{ title: string; path: string }[]>>;
  listNotes(notesRoot: string): Promise<ApiResponse<any[]>>;
  deleteNote(path: string): Promise<ApiResponse<boolean>>;
  moveNote(path: string, newDir: string): Promise<ApiResponse<string>>;
  initSampleRules(notesRoot: string): Promise<ApiResponse<boolean>>;
  listRuleFiles(notesRoot: string): Promise<ApiResponse<string[]>>;
  readRule(notesRoot: string, fileName: string): Promise<ApiResponse<string>>;
  saveRule(notesRoot: string, fileName: string, content: string): Promise<ApiResponse<boolean>>;
  generateRule(ruleName: string, settings: AppSettings): Promise<ApiResponse<string>>;
  readNoteContent(notePath: string): Promise<ApiResponse<string>>;
  saveNoteContent(notePath: string, content: string): Promise<ApiResponse<boolean>>;
  exportXlsx(
    sheets: { name: string; data: any[][] }[],
    defaultFileName?: string
  ): Promise<ApiResponse<string>>;
  previewAi(
    items: DropItem[] | undefined,
    text: string | undefined,
    settings: AppSettings,
    userDescription?: string
  ): Promise<ApiResponse<string>>;
  onAiProgress(cb: (ev: AiProgressEvent) => void): () => void;
  windowMinimize(): void;
  windowMaximize(): void;
  windowClose(): void;
  windowIsMaximized(): Promise<boolean>;
  onWindowMaximizeChange(cb: (isMaximized: boolean) => void): () => void;
}

declare global {
  interface Window {
    workkb: WorkkbApi;
  }
}
