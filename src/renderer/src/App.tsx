import { useEffect, useState } from 'react';
import type { AppSettings } from '../../main/types';
import { WorkPage } from './components/WorkPage';
import { SettingsPage } from './components/SettingsPage';
import { NotesPage } from './components/NotesPage';

function WindowControls(): JSX.Element {
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    if (!window.workkb) return;
    window.workkb.windowIsMaximized().then(setIsMaximized);
    const off = window.workkb.onWindowMaximizeChange((maximized) => {
      setIsMaximized(maximized);
    });
    return off;
  }, []);

  return (
    <div className="window-controls">
      <button className="window-btn minimize" onClick={() => window.workkb?.windowMinimize()} title="最小化">
        <svg width="10" height="10" viewBox="0 0 10 10">
          <path d="M0 5h10" stroke="currentColor" strokeWidth="1.2" />
        </svg>
      </button>
      <button
        className="window-btn maximize"
        onClick={() => window.workkb?.windowMaximize()}
        title={isMaximized ? '还原' : '最大化'}
      >
        {isMaximized ? (
          <svg width="10" height="10" viewBox="0 0 10 10">
            <path d="M2 0h6v6H2zM0 2v6h6" stroke="currentColor" strokeWidth="1.1" fill="none" />
          </svg>
        ) : (
          <svg width="10" height="10" viewBox="0 0 10 10">
            <rect x="0.5" y="0.5" width="9" height="9" stroke="currentColor" strokeWidth="1.1" fill="none" />
          </svg>
        )}
      </button>
      <button className="window-btn close" onClick={() => window.workkb?.windowClose()} title="关闭">
        <svg width="10" height="10" viewBox="0 0 10 10">
          <path d="M0 0l10 10M10 0L0 10" stroke="currentColor" strokeWidth="1.3" />
        </svg>
      </button>
    </div>
  );
}

const defaultSettings: AppSettings = {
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

export function App(): JSX.Element {
  const [page, setPage] = useState<'work' | 'settings' | 'notes'>('work');
  const [settings, setSettings] = useState<AppSettings>(defaultSettings);

  useEffect(() => {
    if (!window.workkb) return;
    void (async () => {
      const res = await window.workkb.loadSettings();
      if (res.ok && res.data) setSettings(res.data);
    })();
  }, []);

  // 应用主题
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme || 'light');
  }, [settings.theme]);

  async function updateSettings(next: AppSettings): Promise<void> {
    setSettings(next);
    const res = await window.workkb.saveSettings(next);
    if (res.ok && res.data) setSettings(res.data);
  }

  return (
    <div className="app-shell">
      {/* 顶部标题栏 - 可拖拽 */}
      <header className="topbar">
        <div className="topbar-drag">
          <div className="topbar-left">
            <div className="app-logo">
              <svg viewBox="0 0 14 14" fill="none" xmlns="http://www.w3.org/2000/svg">
                <rect x="1" y="1" width="5.5" height="5.5" rx="1.5" fill="white" opacity="0.95" />
                <rect x="7.5" y="1" width="5.5" height="5.5" rx="1.5" fill="white" opacity="0.65" />
                <rect x="1" y="7.5" width="5.5" height="5.5" rx="1.5" fill="white" opacity="0.65" />
                <rect x="7.5" y="7.5" width="5.5" height="5.5" rx="1.5" fill="white" opacity="0.35" />
              </svg>
            </div>
            <span className="app-title">
              Work<span>KB</span>Dropper
            </span>
          </div>
          <div className="topbar-right" style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <button
              className="icon-btn"
              title={page === 'notes' ? '返回工作台' : '笔记列表'}
              onClick={() => setPage(page === 'notes' ? 'work' : 'notes')}
              style={{ padding: '4px', background: 'transparent', border: 'none', color: page === 'notes' ? 'var(--primary)' : 'var(--text-inv)', opacity: 0.9, cursor: 'pointer' }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 6h16M4 12h16M4 18h16"></path>
              </svg>
            </button>
            <button
              className="icon-btn"
              title={page === 'settings' ? '返回工作台' : '设置'}
              onClick={() => setPage(page === 'settings' ? 'work' : 'settings')}
              style={{ padding: '4px', background: 'transparent', border: 'none', color: page === 'settings' ? 'var(--primary)' : 'var(--text-inv)', opacity: 0.9, cursor: 'pointer' }}
            >
              <svg width="16" height="16" viewBox="0 0 14 14" fill="none">
                <circle cx="7" cy="7" r="2" stroke="currentColor" strokeWidth="1.4" />
                <path d="M7 1v1.5M7 11.5V13M13 7h-1.5M2.5 7H1M11.2 2.8l-1.06 1.06M3.86 10.14L2.8 11.2M11.2 11.2l-1.06-1.06M3.86 3.86L2.8 2.8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
              </svg>
            </button>
            <WindowControls />
          </div>
        </div>
      </header>

      {/* 路由内容区 */}
      <div className="page-wrapper">
        <div style={{ display: page === 'work' ? 'block' : 'none', height: '100%' }}>
          <WorkPage
            settings={settings}
            onOpenSettings={() => setPage('settings')}
            onUpdateSettings={updateSettings}
            isActive={page === 'work'}
          />
        </div>
        <div style={{ display: page === 'notes' ? 'block' : 'none', height: '100%' }}>
          <NotesPage settings={settings} />
        </div>
        {page === 'settings' && (
          <SettingsPage
            settings={settings}
            onBack={() => setPage('work')}
            onUpdateSettings={updateSettings}
            isActive={page === 'settings'}
          />
        )}
      </div>
      <footer className="footer">Developed by Kj Xing</footer>
    </div>
  );
}
