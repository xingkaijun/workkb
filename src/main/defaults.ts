import { AppSettings } from './types';

export const DEFAULT_SETTINGS: AppSettings = {
  destinationDir: '',
  dateFolderMode: 'day',
  preserveFilename: true,
  theme: 'light',
  aiToMd: {
    enabled: false,
    notesRoot: '',
    notesCategory: 'WorkKB/Inbox',
    appendMode: 'new',
    ruleFile: 'rule.md',
    openai: {
      baseUrl: 'https://api.6666996.xyz/v1',
      model: 'gpt-5.3-codex',
      apiKey: '',
      temperature: 0.2,
      endpointMode: 'auto'
    },
    maxCharsForAi: 24000,
    streaming: false
  }
};
