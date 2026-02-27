import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { DEFAULT_SETTINGS } from './defaults';
import { dropFiles, toDropItems } from './dropper';
import { loadSettings, saveSettings } from './settings';
import { processAiToMd } from './ai/pipeline';
import { ApiResponse, AiProgressEvent, AppSettings, DropItem, DropResult } from './types';

const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);

function getPreloadPath(): string {
  return path.join(__dirname, '..', 'preload', 'index.js');
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1200,
    height: 760,
    minWidth: 960,
    minHeight: 640,
    title: 'WorkKB Dropper',
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    void win.loadURL(process.env.VITE_DEV_SERVER_URL);
    win.webContents.openDevTools({ mode: 'detach' });
    return;
  }

  void win.loadFile(path.join(__dirname, '..', '..', 'dist', 'index.html'));
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('dropper:pick-files', async (): Promise<ApiResponse<string[]>> => {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: 'Select files',
    properties: ['openFile', 'multiSelections']
  });
  if (canceled) return { ok: true, data: [] };
  return { ok: true, data: filePaths };
});

ipcMain.handle('dropper:pick-destination', async (): Promise<ApiResponse<string>> => {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: 'Choose WorkKB destination',
    properties: ['openDirectory', 'createDirectory']
  });
  if (canceled || !filePaths[0]) return { ok: true, data: '' };
  return { ok: true, data: filePaths[0] };
});

ipcMain.handle('dropper:to-items', async (_event, filePaths: string[]): Promise<ApiResponse<DropItem[]>> => {
  try {
    const items = await toDropItems(filePaths);
    return { ok: true, data: items };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Failed to parse files' };
  }
});

ipcMain.handle('settings:load', async (): Promise<ApiResponse<AppSettings>> => {
  try {
    const settings = await loadSettings();
    return { ok: true, data: settings };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Failed to load settings' };
  }
});

ipcMain.handle('settings:save', async (_event, payload: AppSettings): Promise<ApiResponse<AppSettings>> => {
  try {
    const settings = await saveSettings(payload);
    return { ok: true, data: settings };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Failed to save settings' };
  }
});

ipcMain.handle(
  'dropper:run',
  async (_event, payload: { items: DropItem[]; settings: AppSettings }): Promise<ApiResponse<DropResult[]>> => {
    try {
      const safeSettings: AppSettings = {
        ...DEFAULT_SETTINGS,
        ...payload.settings,
        aiToMd: {
          ...DEFAULT_SETTINGS.aiToMd,
          ...(payload.settings?.aiToMd ?? {}),
          openai: {
            ...DEFAULT_SETTINGS.aiToMd.openai,
            ...(payload.settings?.aiToMd?.openai ?? {})
          }
        }
      };

      const results = await dropFiles(payload.items, safeSettings);
      return { ok: true, data: results };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Drop operation failed' };
    }
  }
);

// AI→MD pipeline: push progress via IPC events
ipcMain.handle(
  'ai:process-item',
  async (_event, payload: { item: DropItem; settings: AppSettings }): Promise<ApiResponse<{ notePath: string }>> => {
    const safeSettings: AppSettings = {
      ...DEFAULT_SETTINGS,
      ...payload.settings,
      aiToMd: {
        ...DEFAULT_SETTINGS.aiToMd,
        ...(payload.settings?.aiToMd ?? {}),
        openai: {
          ...DEFAULT_SETTINGS.aiToMd.openai,
          ...(payload.settings?.aiToMd?.openai ?? {})
        }
      }
    };

    const send = (ev: AiProgressEvent): void => {
      // forward to renderer
      try {
        const win = BrowserWindow.getAllWindows()[0];
        win?.webContents.send('ai:progress', ev);
      } catch {
        // ignore
      }
    };

    try {
      send({ itemId: payload.item.id, stage: 'pending' });
      const res = await processAiToMd({
        item: payload.item,
        settings: safeSettings,
        onProgress: send
      });
      if (!res.ok) return { ok: false, error: res.error };
      return { ok: true, data: { notePath: res.notePath } };
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'AI processing failed';
      send({ itemId: payload.item.id, stage: 'error', error: msg });
      return { ok: false, error: msg };
    }
  }
);
