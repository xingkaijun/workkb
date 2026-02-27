import { useEffect, useState } from 'react';
import type { AppSettings } from '../../main/types';
import { WorkPage } from './components/WorkPage';
import { SettingsPage } from './components/SettingsPage';

const defaultSettings: AppSettings = {
  destinationDir: '',
  dateFolderMode: 'day',
  preserveFilename: true,
  aiToMd: {
    enabled: false,
    notesRoot: '',
    notesCategory: 'WorkKB/Inbox',
    appendMode: 'new',
    openai: {
      baseUrl: 'https://api.6666996.xyz/v1',
      model: 'gpt-5.3-codex',
      apiKey: '',
      temperature: 0.2,
      endpointMode: 'auto'
    },
    maxCharsForAi: 24000
  }
};

export function App(): JSX.Element {
  const [page, setPage] = useState<'work' | 'settings'>('work');
  const [settings, setSettings] = useState<AppSettings>(defaultSettings);

  useEffect(() => {
    if (!window.workkb) return;
    void (async () => {
      const res = await window.workkb.loadSettings();
      if (res.ok && res.data) setSettings(res.data);
    })();
  }, []);

  async function updateSettings(next: AppSettings): Promise<void> {
    setSettings(next);
    const res = await window.workkb.saveSettings(next);
    if (res.ok && res.data) setSettings(res.data);
  }

  if (page === 'settings') {
    return (
      <div className="shell">
        <div className="topbar">
          <div className="topbar-title">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ width: 22, height: 22, color: 'var(--primary)' }}>
              <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
            </svg>
            设置
          </div>
        </div>
        <div className="page">
          <SettingsPage settings={settings} onBack={() => setPage('work')} onUpdateSettings={updateSettings} />
        </div>
      </div>
    );
  }

  return (
    <WorkPage
      settings={settings}
      onOpenSettings={() => setPage('settings')}
      onUpdateSettings={updateSettings}
    />
  );
}
