import { useEffect, useMemo, useState } from 'react';
import type { AppSettings, DropItem, DropResult } from '../../main/types';

const defaultSettings: AppSettings = {
  destinationDir: '',
  dateFolderMode: 'day',
  preserveFilename: true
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void (async () => {
      const res = await window.workkb.loadSettings();
      if (res.ok && res.data) setSettings(res.data);
    })();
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
    setBusy(false);

    if (!res.ok || !res.data) {
      setError(res.error ?? 'Drop failed');
      return;
    }

    setResults(res.data);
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
          const paths = Array.from(e.dataTransfer.files).map((f) => f.path).filter(Boolean);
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
                {items.map((item) => (
                  <tr key={item.id}>
                    <td>{item.name + item.ext}</td>
                    <td>{bytes(item.sizeBytes)}</td>
                    <td>{item.sourcePath}</td>
                    <td>
                      <button
                        type="button"
                        className="ghost"
                        onClick={() => setItems(items.filter((x) => x.id !== item.id))}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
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
