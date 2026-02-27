import { useEffect, useMemo, useState } from 'react';
import type { AiProgressEvent, AppSettings, DropItem, DropResult } from '../../main/types';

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
      temperature: 0.2
    },
    maxCharsForAi: 24000
  }
};

function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function App(): JSX.Element {
  const [settings, setSettings] = useState<AppSettings>(defaultSettings);
  const [items, setItems] = useState<DropItem[]>([]);
  const [results, setResults] = useState<DropResult[]>([]);
  const [aiStatus, setAiStatus] = useState<Record<string, { stage: string; message?: string; notePath?: string; error?: string }>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void (async () => {
      const res = await window.workkb.loadSettings();
      if (res.ok && res.data) setSettings(res.data);
    })();

    const off = window.workkb.onAiProgress((ev: AiProgressEvent) => {
      setAiStatus((prev) => ({
        ...prev,
        [ev.itemId]: {
          stage: ev.stage,
          message: ev.message,
          notePath: ev.notePath,
          error: ev.error
        }
      }));
    });

    return () => off();
  }, []);

  const totalSize = useMemo(() => items.reduce((acc, item) => acc + item.sizeBytes, 0), [items]);

  async function addPaths(paths: string[]): Promise<void> {
    if (paths.length === 0) return;
    const res = await window.workkb.toItems(paths);
    if (!res.ok || !res.data) {
      setError(res.error ?? 'Failed to load files');
      return;
    }

    const seen = new Set(items.map((i) => i.sourcePath));
    const merged = [...items];
    for (const next of res.data) {
      if (!seen.has(next.sourcePath)) {
        merged.push(next);
        seen.add(next.sourcePath);
      }
    }
    setItems(merged);
  }

  async function onSelectFiles(): Promise<void> {
    const picked = await window.workkb.pickFiles();
    if (picked.ok && picked.data) {
      await addPaths(picked.data);
    }
  }

  async function onPickDestination(): Promise<void> {
    const picked = await window.workkb.pickDestination();
    if (picked.ok && picked.data) {
      const next = { ...settings, destinationDir: picked.data };
      setSettings(next);
      await window.workkb.saveSettings(next);
    }
  }

  async function updateSettings(next: AppSettings): Promise<void> {
    setSettings(next);
    const res = await window.workkb.saveSettings(next);
    if (!res.ok) setError(res.error ?? 'Failed to save settings');
  }

  async function onDropNow(): Promise<void> {
    setError('');
    if (!settings.destinationDir) {
      setError('Choose a destination folder first.');
      return;
    }
    if (items.length === 0) {
      setError('Add at least one file.');
      return;
    }

    setBusy(true);
    const res = await window.workkb.runDrop(items, settings);

    if (!res.ok || !res.data) {
      setBusy(false);
      setError(res.error ?? 'Drop failed');
      return;
    }

    setResults(res.data);

    // Optional AI→MD pass (non-blocking UI updates via ai:progress events)
    if (settings.aiToMd?.enabled) {
      for (const item of items) {
        setAiStatus((prev) => ({ ...prev, [item.id]: { stage: 'pending' } }));
        // fire-and-forget per file
        void window.workkb.processAi(item, settings).then((r) => {
          if (!r.ok) {
            setAiStatus((prev) => ({ ...prev, [item.id]: { stage: 'error', error: r.error ?? 'AI failed' } }));
          }
        });
      }
    }

    setBusy(false);
  }

  return (
    <div className="app">
      <header className="hero">
        <h1>WorkKB Dropper</h1>
        <p>Import files into your WorkKB folder with consistent naming and date folders.</p>
      </header>

      <section
        className="dropZone"
        onDragOver={(e) => {
          e.preventDefault();
        }}
        onDrop={(e) => {
          e.preventDefault();
          const paths = Array.from(e.dataTransfer.files)
            .map((f) => (f as unknown as { path?: string }).path)
            .filter(Boolean) as string[];
          void addPaths(paths);
        }}
      >
        <strong>Drop files here</strong>
        <span>or</span>
        <button type="button" onClick={() => void onSelectFiles()}>
          Select Files
        </button>
      </section>

      <section className="settings card">
        <h2>Destination</h2>
        <div className="row">
          <input type="text" readOnly value={settings.destinationDir} placeholder="Choose your WorkKB root folder" />
          <button type="button" onClick={() => void onPickDestination()}>
            Browse
          </button>
        </div>
        <div className="row">
          <label>
            Date Folder
            <select
              value={settings.dateFolderMode}
              onChange={(e) =>
                void updateSettings({ ...settings, dateFolderMode: e.target.value as AppSettings['dateFolderMode'] })
              }
            >
              <option value="day">YYYY-MM-DD</option>
              <option value="month">YYYY-MM</option>
              <option value="none">None</option>
            </select>
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={settings.preserveFilename}
              onChange={(e) => void updateSettings({ ...settings, preserveFilename: e.target.checked })}
            />
            Preserve filename
          </label>
        </div>

        <h2 style={{ marginTop: 16 }}>AI → Markdown</h2>
        <div className="row">
          <label className="checkbox">
            <input
              type="checkbox"
              checked={Boolean(settings.aiToMd?.enabled)}
              onChange={(e) => void updateSettings({ ...settings, aiToMd: { ...settings.aiToMd, enabled: e.target.checked } })}
            />
            Enable AI processing
          </label>
        </div>
        <div className="row">
          <label style={{ flex: 1 }}>
            Notes Root
            <input
              type="text"
              value={settings.aiToMd?.notesRoot ?? ''}
              placeholder="e.g. /mnt/kjxing/mobile"
              onChange={(e) => void updateSettings({ ...settings, aiToMd: { ...settings.aiToMd, notesRoot: e.target.value } })}
            />
          </label>
          <label style={{ flex: 1 }}>
            Category
            <input
              type="text"
              value={settings.aiToMd?.notesCategory ?? ''}
              placeholder="WorkKB/Inbox"
              onChange={(e) =>
                void updateSettings({ ...settings, aiToMd: { ...settings.aiToMd, notesCategory: e.target.value } })
              }
            />
          </label>
        </div>
        <div className="row">
          <label>
            Append Mode
            <select
              value={settings.aiToMd?.appendMode ?? 'new'}
              onChange={(e) => void updateSettings({ ...settings, aiToMd: { ...settings.aiToMd, appendMode: e.target.value as any } })}
            >
              <option value="new">New note</option>
              <option value="append-existing">Append existing</option>
              <option value="ask">Ask (defaults to new)</option>
            </select>
          </label>
        </div>
        <div className="row">
          <label style={{ flex: 1 }}>
            OpenAI Base URL
            <input
              type="text"
              value={settings.aiToMd?.openai?.baseUrl ?? ''}
              placeholder="https://api.6666996.xyz/v1"
              onChange={(e) =>
                void updateSettings({
                  ...settings,
                  aiToMd: { ...settings.aiToMd, openai: { ...settings.aiToMd.openai, baseUrl: e.target.value } }
                })
              }
            />
          </label>
          <label style={{ flex: 1 }}>
            Model
            <input
              type="text"
              value={settings.aiToMd?.openai?.model ?? ''}
              placeholder="gpt-5.3-codex"
              onChange={(e) =>
                void updateSettings({
                  ...settings,
                  aiToMd: { ...settings.aiToMd, openai: { ...settings.aiToMd.openai, model: e.target.value } }
                })
              }
            />
          </label>
        </div>
        <div className="row">
          <label style={{ flex: 1 }}>
            API Key
            <input
              type="password"
              value={settings.aiToMd?.openai?.apiKey ?? ''}
              placeholder="(stored locally)"
              onChange={(e) =>
                void updateSettings({
                  ...settings,
                  aiToMd: { ...settings.aiToMd, openai: { ...settings.aiToMd.openai, apiKey: e.target.value } }
                })
              }
            />
          </label>
          <label style={{ width: 160 }}>
            Temperature
            <input
              type="number"
              step="0.1"
              min="0"
              max="2"
              value={settings.aiToMd?.openai?.temperature ?? 0.2}
              onChange={(e) =>
                void updateSettings({
                  ...settings,
                  aiToMd: {
                    ...settings.aiToMd,
                    openai: { ...settings.aiToMd.openai, temperature: Number(e.target.value) }
                  }
                })
              }
            />
          </label>
        </div>
      </section>

      <section className="files card">
        <div className="filesHeader">
          <h2>Files ({items.length})</h2>
          <span>Total: {bytes(totalSize)}</span>
        </div>
        <div className="scroll">
          {items.length === 0 ? (
            <p className="empty">No files added yet.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Size</th>
                  <th>Path</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const s = aiStatus[item.id];
                  return (
                    <tr key={item.id}>
                      <td>{item.name + item.ext}</td>
                      <td>{bytes(item.sizeBytes)}</td>
                      <td>{item.sourcePath}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {settings.aiToMd?.enabled ? (
                          <span style={{ marginRight: 8 }}>
                            {s?.stage ? s.stage : '—'}
                            {s?.notePath ? ' ✓' : ''}
                            {s?.error ? ` (${s.error})` : ''}
                          </span>
                        ) : null}
                        <button
                          type="button"
                          className="ghost"
                          onClick={() => setItems(items.filter((x) => x.id !== item.id))}
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        <div className="actions">
          <button type="button" className="ghost" onClick={() => setItems([])} disabled={items.length === 0 || busy}>
            Clear List
          </button>
          <button type="button" onClick={() => void onDropNow()} disabled={busy}>
            {busy ? 'Dropping...' : 'Drop to WorkKB'}
          </button>
        </div>
      </section>

      <section className="log card">
        <h2>Activity</h2>
        {error && <p className="error">{error}</p>}
        {!error && results.length === 0 && <p className="empty">No activity yet.</p>}
        {results.length > 0 && (
          <ul>
            {results.map((r) => (
              <li key={r.id} className={r.status}>
                <strong>{r.status.toUpperCase()}</strong> {r.sourcePath}
                {r.targetPath ? ` -> ${r.targetPath}` : ''}
                {` (${r.message})`}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
