import { promises as fs } from 'node:fs';
import path from 'node:path';
import { app, safeStorage } from 'electron';
import { DEFAULT_SETTINGS } from './defaults';
import { AppSettings } from './types';

const ENCRYPTED_PREFIX = 'enc_v1__';

function encryptApiKey(key: string): string {
  if (!key) return key;
  if (key.startsWith(ENCRYPTED_PREFIX)) return key; // already encrypted
  if (!safeStorage.isEncryptionAvailable()) return key;
  try {
    return ENCRYPTED_PREFIX + safeStorage.encryptString(key).toString('base64');
  } catch (error) {
    console.error('Failed to encrypt API key:', error);
    return key;
  }
}

function decryptApiKey(encrypted: string): string {
  if (!encrypted) return encrypted;
  if (!encrypted.startsWith(ENCRYPTED_PREFIX)) return encrypted; // not encrypted (legacy plain text)
  if (!safeStorage.isEncryptionAvailable()) {
    console.warn('safeStorage is not available for decryption.');
    return ''; // Can't decrypt, better return empty than returning the encrypted blob
  }
  try {
    const base64Str = encrypted.substring(ENCRYPTED_PREFIX.length);
    return safeStorage.decryptString(Buffer.from(base64Str, 'base64'));
  } catch (error) {
    // fallback
    console.error('Failed to decrypt API key:', error);
    return ''; // prevent passing garbage to API
  }
}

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
    preserveFilename:
      typeof input?.preserveFilename === 'boolean' ? input.preserveFilename : DEFAULT_SETTINGS.preserveFilename,
    theme:
      input?.theme === 'light' || input?.theme === 'dark' || input?.theme === 'blue' || input?.theme === 'purple'
        ? input.theme
        : DEFAULT_SETTINGS.theme,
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
        baseUrl:
          typeof rawAi?.openai?.baseUrl === 'string' ? rawAi.openai.baseUrl : DEFAULT_SETTINGS.aiToMd.openai.baseUrl,
        model: typeof rawAi?.openai?.model === 'string' ? rawAi.openai.model : DEFAULT_SETTINGS.aiToMd.openai.model,
        apiKey: typeof rawAi?.openai?.apiKey === 'string' ? rawAi.openai.apiKey : DEFAULT_SETTINGS.aiToMd.openai.apiKey,
        temperature:
          typeof rawAi?.openai?.temperature === 'number' && Number.isFinite(rawAi.openai.temperature)
            ? rawAi.openai.temperature
            : DEFAULT_SETTINGS.aiToMd.openai.temperature,
        endpointMode:
          rawAi?.openai?.endpointMode === 'auto' ||
          rawAi?.openai?.endpointMode === 'responses' ||
          rawAi?.openai?.endpointMode === 'chat_completions'
            ? rawAi.openai.endpointMode
            : DEFAULT_SETTINGS.aiToMd.openai.endpointMode
      },
      maxCharsForAi:
        typeof rawAi?.maxCharsForAi === 'number' && Number.isFinite(rawAi.maxCharsForAi)
          ? rawAi.maxCharsForAi
          : DEFAULT_SETTINGS.aiToMd.maxCharsForAi,
      streaming: typeof rawAi?.streaming === 'boolean' ? rawAi.streaming : DEFAULT_SETTINGS.aiToMd.streaming
    }
  };
}

export async function loadSettings(): Promise<AppSettings> {
  try {
    const raw = await fs.readFile(getSettingsPath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const settings = sanitizeSettings(parsed);
    // 解密
    if (settings.aiToMd.openai.apiKey) {
      settings.aiToMd.openai.apiKey = decryptApiKey(settings.aiToMd.openai.apiKey);
    }
    return settings;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(next: AppSettings): Promise<AppSettings> {
  const safe = sanitizeSettings(next);

  // Clone to avoid mutating the object returned to IPC caller
  const cloneToSave = JSON.parse(JSON.stringify(safe)) as AppSettings;
  if (cloneToSave.aiToMd.openai.apiKey) {
    cloneToSave.aiToMd.openai.apiKey = encryptApiKey(cloneToSave.aiToMd.openai.apiKey);
  }

  const filePath = getSettingsPath();
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(cloneToSave, null, 2), 'utf8');
  return safe;
}
