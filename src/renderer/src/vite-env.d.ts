/// <reference types="vite/client" />

import type { AiProgressEvent, AppSettings, DropItem, DropResult } from '../../main/types';

type ApiResponse<T> = {
  ok: boolean;
  data?: T;
  error?: string;
};

declare global {
  interface Window {
    workkb: {
      pickFiles: () => Promise<ApiResponse<string[]>>;
      pickDestination: () => Promise<ApiResponse<string>>;
      toItems: (filePaths: string[]) => Promise<ApiResponse<DropItem[]>>;
      loadSettings: () => Promise<ApiResponse<AppSettings>>;
      saveSettings: (settings: AppSettings) => Promise<ApiResponse<AppSettings>>;
      runDrop: (items: DropItem[], settings: AppSettings) => Promise<ApiResponse<DropResult[]>>;
      processAi: (item: DropItem, settings: AppSettings) => Promise<ApiResponse<{ notePath: string }>>;
      onAiProgress: (cb: (ev: AiProgressEvent) => void) => () => void;
    };
  }
}

export {};
