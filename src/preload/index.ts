import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { AiProgressEvent, AppSettings, DropItem, DropResult } from '../main/types';

type ApiResponse<T> = {
  ok: boolean;
  data?: T;
  error?: string;
};

const api = {
  // Files
  pickFiles: (): Promise<ApiResponse<string[]>> => ipcRenderer.invoke('dropper:pick-files'),
  pickDestination: (): Promise<ApiResponse<string>> => ipcRenderer.invoke('dropper:pick-destination'),
  toItems: (filePaths: string[]): Promise<ApiResponse<DropItem[]>> => ipcRenderer.invoke('dropper:to-items', filePaths),
  runDrop: (items: DropItem[], settings: AppSettings): Promise<ApiResponse<DropResult[]>> =>
    ipcRenderer.invoke('dropper:run', { items, settings }),

  // Get real file path from dropped File object (Electron webUtils)
  getPathForFile: (file: File): string => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },

  // Settings
  loadSettings: (): Promise<ApiResponse<AppSettings>> => ipcRenderer.invoke('settings:load'),
  saveSettings: (settings: AppSettings): Promise<ApiResponse<AppSettings>> =>
    ipcRenderer.invoke('settings:save', settings),

  // AI processing
  generateMetadata: (
    items: DropItem[] | undefined,
    text: string | undefined,
    settings: AppSettings,
    userDescription?: string
  ): Promise<ApiResponse<any>> =>
    ipcRenderer.invoke('ai:generate-metadata', { items, text, settings, userDescription }),

  confirmWrite: (
    metadata: any,
    settings: AppSettings,
    related: any[],
    items?: DropItem[],
    attachmentPaths?: string[],
    userDescription?: string,
    appendTarget?: string
  ): Promise<ApiResponse<{ notePath: string }>> =>
    ipcRenderer.invoke('ai:confirm-write', { metadata, settings, related, items, attachmentPaths, userDescription, appendTarget }),
  processAi: (
    item: DropItem,
    settings: AppSettings,
    userDescription?: string,
    appendTarget?: string
  ): Promise<ApiResponse<{ notePath: string }>> =>
    ipcRenderer.invoke('ai:process-item', { item, settings, userDescription, appendTarget }),

  // Text-only (no file) AI processing
  processTextOnly: (
    text: string,
    settings: AppSettings,
    appendTarget?: string
  ): Promise<ApiResponse<{ notePath: string }>> =>
    ipcRenderer.invoke('ai:process-text-only', { text, settings, appendTarget }),

  // Batch AI processing
  processBatch: (
    items: DropItem[],
    settings: AppSettings,
    userDescription?: string,
    appendTarget?: string
  ): Promise<ApiResponse<{ notePath: string }>> =>
    ipcRenderer.invoke('ai:process-batch', { items, settings, userDescription, appendTarget }),

  // Notes search
  searchNotes: (query: string, notesRoot: string): Promise<ApiResponse<{ title: string; path: string }[]>> =>
    ipcRenderer.invoke('notes:search', { query, notesRoot }),

  // Notes management
  listNotes: (notesRoot: string): Promise<ApiResponse<any[]>> =>
    ipcRenderer.invoke('notes:list', notesRoot),
  deleteNote: (path: string): Promise<ApiResponse<boolean>> =>
    ipcRenderer.invoke('notes:delete', path),
  moveNote: (path: string, newDir: string): Promise<ApiResponse<string>> =>
    ipcRenderer.invoke('notes:move', { path, newDir }),

  // 行为规则文件管理
  initSampleRules: (notesRoot: string): Promise<ApiResponse<boolean>> =>
    ipcRenderer.invoke('rule:init-samples', notesRoot),
  listRuleFiles: (notesRoot: string): Promise<ApiResponse<string[]>> =>
    ipcRenderer.invoke('rule:list-files', notesRoot),
  readRule: (notesRoot: string, fileName: string): Promise<ApiResponse<string>> =>
    ipcRenderer.invoke('rule:read', { notesRoot, fileName }),
  saveRule: (notesRoot: string, fileName: string, content: string): Promise<ApiResponse<boolean>> =>
    ipcRenderer.invoke('rule:save', { notesRoot, fileName, content }),
  generateRule: (ruleName: string, settings: AppSettings): Promise<ApiResponse<string>> =>
    ipcRenderer.invoke('rule:generate', { ruleName, settings }),
  readNoteContent: (notePath: string): Promise<ApiResponse<string>> =>
    ipcRenderer.invoke('note:read-content', notePath),
  saveNoteContent: (notePath: string, content: string): Promise<ApiResponse<boolean>> =>
    ipcRenderer.invoke('note:save-content', { notePath, content }),

  exportXlsx: (
    sheets: { name: string; data: any[][] }[],
    defaultFileName?: string
  ): Promise<ApiResponse<string>> =>
    ipcRenderer.invoke('export:xlsx', { sheets, defaultFileName }),
  previewAi: (
    items: DropItem[] | undefined,
    text: string | undefined,
    settings: AppSettings,
    userDescription?: string
  ): Promise<ApiResponse<string>> => ipcRenderer.invoke('ai:preview', { items, text, settings, userDescription }),

  // AI progress events
  onAiProgress: (cb: (ev: AiProgressEvent) => void): (() => void) => {
    const handler = (_event: unknown, ev: AiProgressEvent) => cb(ev);
    ipcRenderer.on('ai:progress', handler);
    return () => ipcRenderer.off('ai:progress', handler);
  },

  // Window controls
  windowMinimize: (): void => ipcRenderer.send('window:minimize'),
  windowMaximize: (): void => ipcRenderer.send('window:maximize'),
  windowClose: (): void => ipcRenderer.send('window:close'),
  windowIsMaximized: (): Promise<boolean> => ipcRenderer.invoke('window:is-maximized'),
  onWindowMaximizeChange: (cb: (isMaximized: boolean) => void): (() => void) => {
    const handler = (_event: unknown, isMaximized: boolean) => cb(isMaximized);
    ipcRenderer.on('window:maximize-change', handler);
    return () => ipcRenderer.off('window:maximize-change', handler);
  }
};

contextBridge.exposeInMainWorld('workkb', api);
