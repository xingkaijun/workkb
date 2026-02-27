import { promises as fs } from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { DEFAULT_SETTINGS } from './defaults';
import { AppSettings } from './types';

function getSettingsPath(): string {
  return path.join(app.getPath('userData'), 'settings.json');
}

function sanitizeSettings(input: Partial<AppSettings> | undefined): AppSettings {
  return {
    destinationDir: typeof input?.destinationDir === 'string' ? input.destinationDir : DEFAULT_SETTINGS.destinationDir,
    dateFolderMode:
      input?.dateFolderMode === 'day' || input?.dateFolderMode === 'month' || input?.dateFolderMode === 'none'
        ? input.dateFolderMode
        : DEFAULT_SETTINGS.dateFolderMode,
    preserveFilename: typeof input?.preserveFilename === 'boolean' ? input.preserveFilename : DEFAULT_SETTINGS.preserveFilename
  };
}

export async function loadSettings(): Promise<AppSettings> {
  try {
    const raw = await fs.readFile(getSettingsPath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return sanitizeSettings(parsed);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(next: AppSettings): Promise<AppSettings> {
  const safe = sanitizeSettings(next);
  const filePath = getSettingsPath();
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(safe, null, 2), 'utf8');
  return safe;
}
