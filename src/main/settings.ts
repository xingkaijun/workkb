import { promises as fs } from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { DEFAULT_SETTINGS } from './defaults';
import { AppSettings } from './types';

function getSettingsPath(): string {
  return path.join(app.getPath('userData'), 'settings.json');
}

function sanitizeSettings(input: Partial<AppSettings> | undefined): AppSettings {
  const rawAi = (input as Partial<AppSettings>)?.aiToMd;

  return {
    destinationDir: typeof input?.destinationDir === 'string' ? input.destinationDir : DEFAULT_SETTINGS.destinationDir,
    dateFolderMode:
      input?.dateFolderMode === 'day' || input?.dateFolderMode === 'month' || input?.dateFolderMode === 'none'
        ? input.dateFolderMode
        : DEFAULT_SETTINGS.dateFolderMode,
    preserveFilename: typeof input?.preserveFilename === 'boolean' ? input.preserveFilename : DEFAULT_SETTINGS.preserveFilename,
    aiToMd: {
      enabled: typeof rawAi?.enabled === 'boolean' ? rawAi.enabled : DEFAULT_SETTINGS.aiToMd.enabled,
      notesRoot: typeof rawAi?.notesRoot === 'string' ? rawAi.notesRoot : DEFAULT_SETTINGS.aiToMd.notesRoot,
      notesCategory:
        typeof rawAi?.notesCategory === 'string' && rawAi.notesCategory.trim()
          ? rawAi.notesCategory
          : DEFAULT_SETTINGS.aiToMd.notesCategory,
      appendMode:
        rawAi?.appendMode === 'new' || rawAi?.appendMode === 'append-existing' || rawAi?.appendMode === 'ask'
          ? rawAi.appendMode
          : DEFAULT_SETTINGS.aiToMd.appendMode,
      ruleFile: typeof rawAi?.ruleFile === 'string' ? rawAi.ruleFile : DEFAULT_SETTINGS.aiToMd.ruleFile,
      openai: {
        baseUrl: typeof rawAi?.openai?.baseUrl === 'string' ? rawAi.openai.baseUrl : DEFAULT_SETTINGS.aiToMd.openai.baseUrl,
        model: typeof rawAi?.openai?.model === 'string' ? rawAi.openai.model : DEFAULT_SETTINGS.aiToMd.openai.model,
        apiKey: typeof rawAi?.openai?.apiKey === 'string' ? rawAi.openai.apiKey : DEFAULT_SETTINGS.aiToMd.openai.apiKey,
        temperature:
          typeof rawAi?.openai?.temperature === 'number' && Number.isFinite(rawAi.openai.temperature)
            ? rawAi.openai.temperature
            : DEFAULT_SETTINGS.aiToMd.openai.temperature,
        endpointMode:
          rawAi?.openai?.endpointMode === 'auto' || rawAi?.openai?.endpointMode === 'responses' || rawAi?.openai?.endpointMode === 'chat_completions'
            ? rawAi.openai.endpointMode
            : DEFAULT_SETTINGS.aiToMd.openai.endpointMode
      },
      maxCharsForAi:
        typeof rawAi?.maxCharsForAi === 'number' && Number.isFinite(rawAi.maxCharsForAi)
          ? rawAi.maxCharsForAi
          : DEFAULT_SETTINGS.aiToMd.maxCharsForAi
    }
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
