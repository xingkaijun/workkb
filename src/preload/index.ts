import { contextBridge, ipcRenderer } from 'electron';
import { AppSettings, DropItem, DropResult } from '../main/types';

type ApiResponse<T> = {
  ok: boolean;
  data?: T;
  error?: string;
};

const api = {
  pickFiles: (): Promise<ApiResponse<string[]>> => ipcRenderer.invoke('dropper:pick-files'),
  pickDestination: (): Promise<ApiResponse<string>> => ipcRenderer.invoke('dropper:pick-destination'),
  toItems: (filePaths: string[]): Promise<ApiResponse<DropItem[]>> => ipcRenderer.invoke('dropper:to-items', filePaths),
  loadSettings: (): Promise<ApiResponse<AppSettings>> => ipcRenderer.invoke('settings:load'),
  saveSettings: (settings: AppSettings): Promise<ApiResponse<AppSettings>> => ipcRenderer.invoke('settings:save', settings),
  runDrop: (items: DropItem[], settings: AppSettings): Promise<ApiResponse<DropResult[]>> =>
    ipcRenderer.invoke('dropper:run', { items, settings })
};

contextBridge.exposeInMainWorld('workkb', api);
