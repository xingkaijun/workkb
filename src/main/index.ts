import path from 'node:path';
import { promises as fs } from 'node:fs';
import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { DEFAULT_SETTINGS } from './defaults';
import { dropFiles, toDropItems } from './dropper';
import { loadSettings, saveSettings } from './settings';
import { processAiToMd, processTextOnlyToMd, processBatchToMd, generateMetadataOnly, confirmAndWrite } from './ai/pipeline';
import { buildNotesIndex, findBestMatch, deleteNote, moveNote } from './ai/notesIndex';
import { getRulesDir, getRulePath } from './rulesDir';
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
    frame: false,
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  // Debug: Listen for loading errors
  win.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL) => {
    const errorMsg = `Page failed to load: ${errorCode} ${errorDescription} at ${validatedURL}`;
    console.error(errorMsg);
    // Use dialog to show error in production
    if (!isDev) {
      dialog.showErrorBox('Renderer Loading Error', errorMsg);
    }
  });

  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    void win.loadURL(process.env.VITE_DEV_SERVER_URL);
    win.webContents.openDevTools({ mode: 'detach' });
    return;
  }

  const indexPath = path.join(__dirname, '..', '..', 'dist', 'index.html');
  console.log('Loading index from:', indexPath);

  void win.loadFile(indexPath).catch((err) => {
    console.error('Failed to load file:', err);
  });

  // Temporarily enable dev tools in production to debug white screen
  // User can use Ctrl+Shift+I or we can just open it
  // win.webContents.openDevTools({ mode: 'detach' });
}

async function initSampleRules(): Promise<void> {
  try {
    const settings = await loadSettings();
    if (!settings.aiToMd.notesRoot) return;

    // Ensure notesRoot exists
    try {
      await fs.mkdir(settings.aiToMd.notesRoot, { recursive: true });
    } catch {
      // ignore
    }

    // Ensure _rules directory exists
    const rulesDir = getRulesDir(settings.aiToMd.notesRoot);
    try {
      await fs.mkdir(rulesDir, { recursive: true });
    } catch {
      // ignore
    }

    // Determine sample rules source directory
    // app.getAppPath() points to the asar root when packaged, or the project root when in dev
    const sampleDir = path.join(app.getAppPath(), 'sample-rules');

    try {
      const samples = await fs.readdir(sampleDir);
      let copiedCount = 0;
      for (const file of samples) {
        if (file.toLowerCase().endsWith('.md')) {
          const src = path.join(sampleDir, file);
          const dest = path.join(rulesDir, file);

          // Only copy if file doesn't exist in destination
          try {
            await fs.access(dest);
          } catch {
            await fs.copyFile(src, dest);
            copiedCount++;
          }
        }
      }
      if (copiedCount > 0) {
        console.log(`Copied ${copiedCount} sample rules to ${rulesDir}`);
      }
    } catch (err) {
      console.error('Failed to copy sample rules:', err);
    }
  } catch (err) {
    console.error('initSampleRules error:', err);
  }
}

// Global error handling for main process
process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
  dialog.showErrorBox('Main Process Error', error.stack || error.message);
});

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Rejection:', reason);
  // Optional: dialog.showErrorBox('Unhandled Rejection', String(reason));
});

app.whenReady().then(() => {
  createWindow();
  void initSampleRules();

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

// ── AI Processing (Generate Metadata Only) ──
ipcMain.handle(
  'ai:generate-metadata',
  async (
    _event,
    payload: { items?: DropItem[]; text?: string; settings: AppSettings; userDescription?: string }
  ) => {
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
      const progressId = payload.items && payload.items.length > 0 ? payload.items[0].id : 'text';
      send({ itemId: progressId, stage: 'pending' });
      const res = await generateMetadataOnly({
        items: payload.items,
        text: payload.text,
        settings: safeSettings,
        onProgress: send,
        userDescription: payload.userDescription
      });
      if (!res.ok) {
        send({ itemId: progressId, stage: 'error', error: res.error });
        return { ok: false, error: res.error };
      }
      return { ok: true, data: { metadata: res.metadata, related: res.related, attachmentPaths: res.attachmentPaths } };
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Metadata generation failed';
      const progressId = payload.items && payload.items.length > 0 ? payload.items[0].id : 'text';
      send({ itemId: progressId, stage: 'error', error: msg });
      return { ok: false, error: msg };
    }
  }
);

// ── AI Processing (Confirm and Write) ──
ipcMain.handle(
  'ai:confirm-write',
  async (
    _event,
    payload: {
      metadata: any;
      settings: AppSettings;
      items?: DropItem[];
      attachmentPaths?: string[];
      related: any[];
      userDescription?: string;
      appendTarget?: string;
    }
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
    
    // Create a generic progress ID
    const progressId = payload.items && payload.items.length > 0 ? payload.items[0].id : 'text';
    const send = (ev: AiProgressEvent): void => {
      try {
        const win = BrowserWindow.getAllWindows()[0];
        win?.webContents.send('ai:progress', ev);
      } catch {
        // ignore
      }
    };

    try {
      send({ itemId: progressId, stage: 'writing_note', message: '正在生成 Markdown 笔记并写入文件…' });
      const res = await confirmAndWrite({
        metadata: payload.metadata,
        settings: safeSettings,
        items: payload.items,
        attachmentPaths: payload.attachmentPaths,
        related: payload.related,
        userDescription: payload.userDescription,
        appendTarget: payload.appendTarget
      });
      if (!res.ok) {
        send({ itemId: progressId, stage: 'error', error: res.error });
        return { ok: false, error: res.error };
      }
      send({ itemId: progressId, stage: 'done', message: '完成', notePath: res.notePath });
      return { ok: true, data: { notePath: res.notePath } };
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Confirmation write failed';
      send({ itemId: progressId, stage: 'error', error: msg });
      return { ok: false, error: msg };
    }
  }
);

// ── AI Processing (batch files) ──
ipcMain.handle(
  'ai:process-batch',
  async (
    _event,
    payload: { items: DropItem[]; settings: AppSettings; userDescription?: string; appendTarget?: string }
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
      const batchId = 'batch-' + Date.now();
      send({ itemId: batchId, stage: 'pending' });
      const res = await processBatchToMd({
        items: payload.items,
        settings: safeSettings,
        onProgress: send,
        userDescription: payload.userDescription,
        appendTarget: payload.appendTarget
      });
      if (!res.ok) return { ok: false, error: res.error };
      return { ok: true, data: { notePath: res.notePath } };
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'AI processing failed';
      send({ itemId: 'batch', stage: 'error', error: msg });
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
  async (
    _event,
    payload: { query: string; notesRoot: string }
  ): Promise<ApiResponse<{ title: string; path: string }[]>> => {
    try {
      const { query, notesRoot } = payload;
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

ipcMain.handle('notes:list', async (_event, notesRoot: string): Promise<ApiResponse<any[]>> => {
  try {
    if (!notesRoot) return { ok: true, data: [] };
    const index = await buildNotesIndex(notesRoot);
    // Sort by created descending if available, else by title
    index.sort((a, b) => {
      if (a.created && b.created) {
        return new Date(b.created).getTime() - new Date(a.created).getTime();
      }
      return a.title.localeCompare(b.title);
    });
    return { ok: true, data: index };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'List notes failed' };
  }
});

ipcMain.handle('notes:delete', async (_event, targetPath: string): Promise<ApiResponse<boolean>> => {
  try {
    await deleteNote(targetPath);
    return { ok: true, data: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Delete note failed' };
  }
});

ipcMain.handle(
  'notes:move',
  async (_event, payload: { path: string; newDir: string }): Promise<ApiResponse<string>> => {
    try {
      const newPath = await moveNote(payload.path, payload.newDir);
      return { ok: true, data: newPath };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Move note failed' };
    }
  }
);

// ── 行为规则文件管理 ──

// 列出 _rules 目录下所有 .md 文件
// 首次设置 notesRoot 后，前端可调用此接口触发默认规则复制
ipcMain.handle('rule:init-samples', async (_event, notesRoot: string): Promise<ApiResponse<boolean>> => {
  try {
    if (!notesRoot) return { ok: false, error: '未提供 notesRoot' };
    // 确保 notesRoot 和 _rules 目录存在
    await fs.mkdir(notesRoot, { recursive: true });
    const rulesDir = getRulesDir(notesRoot);
    await fs.mkdir(rulesDir, { recursive: true });
    // 复制 sample-rules
    const sampleDir = path.join(app.getAppPath(), 'sample-rules');
    try {
      const samples = await fs.readdir(sampleDir);
      for (const file of samples) {
        if (file.toLowerCase().endsWith('.md')) {
          const src = path.join(sampleDir, file);
          const dest = path.join(rulesDir, file);
          try {
            await fs.access(dest);
          } catch {
            // 读取内容并替换 frontmatter 中的路径
            let content = await fs.readFile(src, 'utf-8');
            const escapedRoot = notesRoot.replace(/\\/g, '\\\\');
            content = content.replace(/notesRoot:\s*".*?"/, `notesRoot: "${escapedRoot}"`);
            content = content.replace(/destinationDir:\s*".*?"/, `destinationDir: "${escapedRoot}\\\\files"`);
            await fs.writeFile(dest, content, 'utf-8');
          }
        }
      }
    } catch {
      /* sample-rules 不存在则跳过 */
    }
    return { ok: true, data: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '初始化失败' };
  }
});

// 列出 _rules 目录下所有 .md 文件
ipcMain.handle('rule:list-files', async (_event, notesRoot: string): Promise<ApiResponse<string[]>> => {
  try {
    if (!notesRoot) return { ok: true, data: [] };
    const rulesDir = getRulesDir(notesRoot);
    await fs.mkdir(rulesDir, { recursive: true });
    const entries = await fs.readdir(rulesDir, { withFileTypes: true });
    const mdFiles = entries
      .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.md'))
      .map((e) => e.name)
      .sort();
    return { ok: true, data: mdFiles };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '无法列出规则文件' };
  }
});

// 读取 _rules 目录下的指定 .md 文件内容
ipcMain.handle(
  'rule:read',
  async (_event, payload: { notesRoot: string; fileName: string }): Promise<ApiResponse<string>> => {
    try {
      if (!payload.notesRoot || !payload.fileName) return { ok: true, data: '' };
      const filePath = getRulePath(payload.notesRoot, payload.fileName);
      const content = await fs.readFile(filePath, 'utf8');
      return { ok: true, data: content };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : '无法读取规则文件' };
    }
  }
);

// 保存内容到 _rules 目录下的指定 .md 文件
ipcMain.handle(
  'rule:save',
  async (_event, payload: { notesRoot: string; fileName: string; content: string }): Promise<ApiResponse<boolean>> => {
    try {
      if (!payload.notesRoot || !payload.fileName) return { ok: false, error: '路径或文件名为空' };
      const rulesDir = getRulesDir(payload.notesRoot);
      await fs.mkdir(rulesDir, { recursive: true });
      const filePath = getRulePath(payload.notesRoot, payload.fileName);
      await fs.writeFile(filePath, payload.content, 'utf8');
      return { ok: true, data: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : '无法保存规则文件' };
    }
  }
);

import { callOpenAiText } from './ai/openaiClient';

ipcMain.handle(
  'rule:generate',
  async (_event, payload: { ruleName: string; settings: AppSettings }): Promise<ApiResponse<string>> => {
    try {
      const aiSettings = payload.settings.aiToMd;
      if (!aiSettings.enabled || !aiSettings.openai.apiKey) {
        return { ok: false, error: '未启用 AI 或者未配置 API Key' };
      }

      const systemPrompt = `你是一个专业的构建提示词系统规则的助手。你的任务是根据收到的"规则名称"，生成对应的 markdown 行文格式。
要求：
- 严格遵循以下的 markdown 结构框架来输出。
- 首部必须包含指定的 YAML Frontmatter（我将在一会传入固定值），不要篡改它们。
- 请用简明的中文填写核心的骨干规则信息。

\`\`\`markdown
---
# notesRoot: 知识库的根目录（生成的 .md 笔记存放路径）
notesRoot: "${aiSettings.notesRoot.replace(/\\/g, '\\\\')}"
# destinationDir: 提取附件并进行原始文件归档的专用目录
destinationDir: "${payload.settings.destinationDir.replace(/\\/g, '\\\\')}"
# notesCategory: 笔记将保存在 notesRoot 之下的某个指定分类子文件夹内
notesCategory: "${aiSettings.notesCategory}"
---
# <此处填入基于规则名称的标题>

## 角色
(简短地说明扮演一个什么样的AI分析者)

## 处理要求
- (任务要求 1)
- (任务要求 2)
- ...

## 标签规范
- (建议必须带上的常用 tag)

## 输出格式
- title 格式：(建议标题怎么定)
\`\`\`
注意千万不要用 markdown code block（不要输出\`\`\`markdown这行）包裹你的回复，请直接以 --- 开始输出内容。
`;

      const res = await callOpenAiText(aiSettings.openai, {
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: `请为【${payload.ruleName}】生成一份系统规则配置文件。` }
        ]
      });

      if (!res.ok) return { ok: false, error: res.error };
      return { ok: true, data: res.data };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }
);

ipcMain.handle('note:read-content', async (_event, notePath: string): Promise<ApiResponse<string>> => {
  try {
    const content = await fs.readFile(notePath, 'utf8');
    return { ok: true, data: content };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '无法读取笔记' };
  }
});

ipcMain.handle(
  'note:save-content',
  async (_event, payload: { notePath: string; content: string }): Promise<ApiResponse<boolean>> => {
    try {
      await fs.writeFile(payload.notePath, payload.content, 'utf8');
      return { ok: true, data: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : '无法保存笔记' };
    }
  }
);

ipcMain.handle(
  'export:xlsx',
  async (
    _event,
    payload: {
      sheets: { name: string; data: any[][] }[];
      defaultFileName?: string;
    }
  ): Promise<ApiResponse<string>> => {
    try {
      const XLSX = require('xlsx');
      const wb = XLSX.utils.book_new();

      for (const sheet of payload.sheets) {
        const ws = XLSX.utils.aoa_to_sheet(sheet.data);
        XLSX.utils.book_append_sheet(wb, ws, sheet.name || 'Sheet1');
      }

      const { canceled, filePath } = await dialog.showSaveDialog({
        title: '导出 Excel',
        defaultPath: payload.defaultFileName || 'export.xlsx',
        filters: [{ name: 'Excel', extensions: ['xlsx'] }]
      });

      if (canceled || !filePath) return { ok: true, data: '' };

      XLSX.writeFile(wb, filePath);
      return { ok: true, data: filePath };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : '导出失败' };
    }
  }
);

import { previewAiBody } from './ai/pipeline';

ipcMain.handle(
  'ai:preview',
  async (
    _event,
    payload: {
      items?: DropItem[];
      text?: string;
      settings: AppSettings;
      userDescription?: string;
    }
  ): Promise<ApiResponse<string>> => {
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
      const res = await previewAiBody({
        items: payload.items && payload.items.length > 0 ? payload.items : undefined,
        text: payload.text,
        settings: safeSettings,
        userDescription: payload.userDescription
      });
      if (!res.ok) return { ok: false, error: res.error };
      return { ok: true, data: res.body };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Preview failed' };
    }
  }
);

// ── Window Controls ──

ipcMain.on('window:minimize', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  win?.minimize();
});

ipcMain.on('window:maximize', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win?.isMaximized()) {
    win.unmaximize();
  } else {
    win?.maximize();
  }
});

ipcMain.on('window:close', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  win?.close();
});

ipcMain.handle('window:is-maximized', (event): boolean => {
  const win = BrowserWindow.fromWebContents(event.sender);
  return win?.isMaximized() ?? false;
});

// Notify renderer of maximize state changes
app.on('browser-window-created', (_event, win) => {
  win.on('maximize', () => {
    win.webContents.send('window:maximize-change', true);
  });
  win.on('unmaximize', () => {
    win.webContents.send('window:maximize-change', false);
  });
});
