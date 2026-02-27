export type DropStatus = 'pending' | 'ok' | 'error';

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
}

export interface AppSettings {
  destinationDir: string;
  dateFolderMode: 'day' | 'month' | 'none';
  preserveFilename: boolean;
}

export interface ApiResponse<T> {
  ok: boolean;
  data?: T;
  error?: string;
}
