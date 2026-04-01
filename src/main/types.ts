export type DropStatus = 'pending' | 'ok' | 'error';

export type AiStage = 'pending' | 'extracting' | 'ai_processing' | 'ai_streaming' | 'indexing_notes' | 'writing_note' | 'done' | 'error';

export interface DropItem {
  id: string;
  sourcePath: string;
  name: string;
  ext: string;
  sizeBytes: number;
}

export interface DropResult {
  id: string;
  sourcePath: string;
  targetPath?: string;
  status: DropStatus;
  message: string;
  ai?: {
    enabled: boolean;
    stage?: AiStage;
    notePath?: string;
    error?: string;
  };
}

export type OpenAiEndpointMode = 'auto' | 'responses' | 'chat_completions';

export interface OpenAiSettings {
  baseUrl: string; // e.g. https://api.6666996.xyz/v1
  model: string; // e.g. gpt-5.3-codex
  apiKey: string; // stored locally in Electron userData
  temperature: number;
  endpointMode: OpenAiEndpointMode;
}

export interface AiToMdSettings {
  enabled: boolean;
  notesRoot: string;
  notesCategory: string; // subfolder under notesRoot
  appendMode: 'new' | 'append-existing' | 'ask';
  ruleFile: string; // 当前选中的行为规则文件名，如 "保函.md"
  openai: OpenAiSettings;
  maxCharsForAi: number;
  streaming: boolean;
}

export interface AppSettings {
  destinationDir: string;
  dateFolderMode: 'day' | 'month' | 'none';
  preserveFilename: boolean;
  theme: 'light' | 'dark' | 'blue' | 'purple';
  aiToMd: AiToMdSettings;
}

export interface AiNoteMetadata {
  title: string;
  summary: string;
  tags: string[];
  fixed_fields: Record<string, string>;
  suggested_links: string[];
}

export interface AiProgressEvent {
  itemId: string;
  stage: AiStage;
  message?: string;
  notePath?: string;
  error?: string;
  /** 流式输出的部分文本 */
  partialText?: string;
}

export interface ApiResponse<T> {
  ok: boolean;
  data?: T;
  error?: string;
}
