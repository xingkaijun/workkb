import path from 'node:path';
import { promises as fs } from 'node:fs';
import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { DEFAULT_SETTINGS } from './defaults';
import { dropFiles, toDropItems } from './dropper';
import { loadSettings, saveSettings } from './settings';
import { processAiToMd, processTextOnlyToMd } from './ai/pipeline';
import { buildNotesIndex, findBestMatch } from './ai/notesIndex';
import type { ApiResponse, AiProgressEvent, AppSettings, DropItem, DropResult } from './types';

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
      nodeIntegration: false,
      sandbox: false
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

// ── File Picking ──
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

// ── Settings ──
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

// ── Drop Files ──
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

// ── AI Processing (with files) ──
ipcMain.handle(
  'ai:process-item',
  async (
    _event,
    payload: { item: DropItem; settings: AppSettings; userDescription?: string; appendTarget?: string }
  ): Promise<ApiResponse<{ notePath: string }>> => {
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
        onProgress: send,
        userDescription: payload.userDescription,
        appendTarget: payload.appendTarget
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

// ── AI Processing (text only, no file) ──
ipcMain.handle(
  'ai:process-text-only',
  async (
    _event,
    payload: { text: string; settings: AppSettings; appendTarget?: string }
  ): Promise<ApiResponse<{ notePath: string }>> => {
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
      try {
        const win = BrowserWindow.getAllWindows()[0];
        win?.webContents.send('ai:progress', ev);
      } catch {
        // ignore
      }
    };

    try {
      const fakeId = 'text-only-' + Date.now();
      send({ itemId: fakeId, stage: 'pending' });
      const res = await processTextOnlyToMd({
        text: payload.text,
        settings: safeSettings,
        onProgress: (ev) => send({ ...ev, itemId: fakeId }),
        appendTarget: payload.appendTarget
      });
      if (!res.ok) return { ok: false, error: res.error };
      return { ok: true, data: { notePath: res.notePath } };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Text processing failed' };
    }
  }
);

// ── Notes Search ──
ipcMain.handle(
  'notes:search',
  async (_event, query: string): Promise<ApiResponse<{ title: string; path: string }[]>> => {
    try {
      const settings = await loadSettings();
      const notesRoot = settings.aiToMd?.notesRoot;
      if (!notesRoot) return { ok: true, data: [] };

      const index = await buildNotesIndex(notesRoot);
      const q = query.trim().toLowerCase();
      if (!q) return { ok: true, data: [] };

      const matches = index
        .filter((e) => e.title.toLowerCase().includes(q))
        .slice(0, 20)
        .map((e) => ({ title: e.title, path: e.absPath }));
      return { ok: true, data: matches };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Search failed' };
    }
  }
);

// ── 行为规则文件管理 ──

// 列出 notesRoot 根目录下所有 .md 文件
ipcMain.handle('rule:list-files', async (_event, notesRoot: string): Promise<ApiResponse<string[]>> => {
  try {
    if (!notesRoot) return { ok: true, data: [] };
    const entries = await fs.readdir(notesRoot, { withFileTypes: true });
    const mdFiles = entries
      .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.md'))
      .map((e) => e.name)
      .sort();
    return { ok: true, data: mdFiles };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '无法列出文件' };
  }
});

// 读取指定的 .md 文件内容
ipcMain.handle('rule:read', async (_event, payload: { notesRoot: string; fileName: string }): Promise<ApiResponse<string>> => {
  try {
    if (!payload.notesRoot || !payload.fileName) return { ok: true, data: '' };
    const filePath = path.join(payload.notesRoot, payload.fileName);
    const content = await fs.readFile(filePath, 'utf8');
    return { ok: true, data: content };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '无法读取文件' };
  }
});

// 保存内容到指定的 .md 文件
ipcMain.handle('rule:save', async (_event, payload: { notesRoot: string; fileName: string; content: string }): Promise<ApiResponse<boolean>> => {
  try {
    if (!payload.notesRoot || !payload.fileName) return { ok: false, error: '路径或文件名为空' };
    const filePath = path.join(payload.notesRoot, payload.fileName);
    await fs.writeFile(filePath, payload.content, 'utf8');
    return { ok: true, data: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '无法保存文件' };
  }
});
