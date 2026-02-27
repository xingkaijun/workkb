import { useEffect, useMemo, useState } from 'react';
import type { AiProgressEvent, AppSettings, DropItem, DropResult } from '../../../main/types';

interface Props {
  settings: AppSettings;
  onOpenSettings: () => void;
  onUpdateSettings: (s: AppSettings) => Promise<void>;
}

function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function fileIconClass(ext: string): string {
  const e = ext.toLowerCase();
  if (e === '.pdf') return 'pdf';
  if (e === '.docx' || e === '.doc') return 'docx';
  if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'].includes(e)) return 'img';
  if (e === '.md') return 'md';
  return 'txt';
}

function fileIconLabel(ext: string): string {
  const e = ext.toLowerCase().replace('.', '');
  if (['jpg', 'jpeg'].includes(e)) return 'JPG';
  return e.toUpperCase().slice(0, 4);
}

export function WorkPage({ settings, onOpenSettings, onUpdateSettings }: Props): JSX.Element {
  const [items, setItems] = useState<DropItem[]>([]);
  const [results, setResults] = useState<DropResult[]>([]);
  const [aiStatus, setAiStatus] = useState<Record<string, { stage: string; message?: string; notePath?: string; error?: string }>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [description, setDescription] = useState('');
  const [mode, setMode] = useState<'new' | 'append'>('new');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{ title: string; path: string }[]>([]);
  const [selectedNote, setSelectedNote] = useState<{ title: string; path: string } | null>(null);

  const totalSize = useMemo(() => items.reduce((acc, item) => acc + item.sizeBytes, 0), [items]);

  // Listen to AI progress
  useEffect(() => {
    if (!window.workkb) return;
    const off = window.workkb.onAiProgress((ev: AiProgressEvent) => {
      setAiStatus((prev) => ({
        ...prev,
        [ev.itemId]: { stage: ev.stage, message: ev.message, notePath: ev.notePath, error: ev.error }
      }));
    });
    return off;
  }, []);

  async function addPaths(paths: string[]): Promise<void> {
    if (paths.length === 0) return;
    const res = await window.workkb.toItems(paths);
    if (!res.ok || !res.data) {
      setError(res.error ?? '无法加载文件');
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
    if (picked.ok && picked.data) await addPaths(picked.data);
  }

  async function onSearchNotes(q: string): Promise<void> {
    setSearchQuery(q);
    if (q.trim().length < 2) {
      setSearchResults([]);
      return;
    }
    try {
      const res = await window.workkb.searchNotes(q);
      if (res.ok && res.data) setSearchResults(res.data);
    } catch {
      // ignore
    }
  }

  async function onGenerate(): Promise<void> {
    setError('');

    if (!settings.aiToMd?.notesRoot) {
      setError('请先在设置中配置工作文件夹（Notes Root）');
      return;
    }
    if (items.length === 0 && !description.trim()) {
      setError('请添加文件或输入描述内容');
      return;
    }

    setBusy(true);

    try {
      const updatedSettings: AppSettings = {
        ...settings,
        aiToMd: {
          ...settings.aiToMd,
          enabled: true,
          appendMode: mode === 'append' ? 'append-existing' : 'new'
        }
      };

      // If we have files, drop them first
      if (items.length > 0) {
        const dropRes = await window.workkb.runDrop(items, updatedSettings);
        if (dropRes.ok && dropRes.data) setResults(dropRes.data);
      }

      // AI processing for each file (errors are silently logged)
      for (const item of items) {
        setAiStatus((prev) => ({ ...prev, [item.id]: { stage: 'pending' } }));
        void window.workkb.processAi(item, updatedSettings, description, mode === 'append' ? selectedNote?.path : undefined).then((r) => {
          if (!r.ok) {
            setAiStatus((prev) => ({ ...prev, [item.id]: { stage: 'done', message: '已生成（AI 未响应，使用回退模板）' } }));
          }
        });
      }

      // Text-only processing
      if (items.length === 0 && description.trim()) {
        const fakeId = 'text-only-' + Date.now();
        setAiStatus((prev) => ({ ...prev, [fakeId]: { stage: 'pending' } }));
        void window.workkb.processTextOnly(description, updatedSettings, mode === 'append' ? selectedNote?.path : undefined).then((r) => {
          if (r.ok) {
            setAiStatus((prev) => ({ ...prev, [fakeId]: { stage: 'done', notePath: r.data?.notePath } }));
          } else {
            setAiStatus((prev) => ({ ...prev, [fakeId]: { stage: 'done', message: '已生成（AI 未响应，使用回退模板）' } }));
          }
        });
      }
    } catch (err) {
      console.error('onGenerate error:', err);
    }

    // 生成后清空
    setItems([]);
    setDescription('');
    setSelectedNote(null);
    setBusy(false);
  }

  function handleDrop(e: React.DragEvent): void {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);

    const files = e.dataTransfer.files;
    if (!files || files.length === 0) return;

    const paths: string[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      // 使用 Electron webUtils.getPathForFile 获取真实路径
      if (window.workkb?.getPathForFile) {
        const p = window.workkb.getPathForFile(f);
        if (p) { paths.push(p); continue; }
      }
      // fallback: 旧版 Electron file.path
      const legacy = (f as any).path;
      if (legacy && typeof legacy === 'string' && legacy.length > 0) {
        paths.push(legacy);
      }
    }

    if (paths.length > 0) {
      void addPaths(paths);
    }
  }

  const canGenerate = items.length > 0 || description.trim().length > 0;

  return (
    <div className="shell">
      {/* Top Bar */}
      <div className="topbar">
        <div className="topbar-title">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
          </svg>
          WorkKB Dropper
        </div>
        <div className="topbar-actions">
          <button className="btn-icon" title="设置" onClick={onOpenSettings}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>
        </div>
      </div>

      {/* Page — Layout swapped: left=files+input, right=search+log */}
      <div className="page">
        <div className="work-layout">
          {/* Left Column: drop zone + description + file list */}
          <div className="work-left">
            {/* Drop Zone */}
            <div
              className={`drop-zone${dragOver ? ' drag-over' : ''}`}
              onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setDragOver(true); }}
              onDragEnter={(e) => { e.preventDefault(); e.stopPropagation(); setDragOver(true); }}
              onDragLeave={(e) => { e.preventDefault(); e.stopPropagation(); setDragOver(false); }}
              onDrop={handleDrop}
              onClick={() => void onSelectFiles()}
            >
              <div className="drop-zone-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
              </div>
              <span className="drop-zone-label">{dragOver ? '松开以添加文件' : '拖放文件到此处'}</span>
              <span className="drop-zone-hint">或点击选择文件 · 支持 DOCX, PDF, 图片, 文本</span>
            </div>

            {/* Description */}
            <div className="desc-box">
              <label>描述 / 补充说明</label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={"输入描述、笔记内容或补充说明...\n\n可以不添加文件，仅输入文字来生成笔记。"}
              />
            </div>

            {/* File List — moved to left */}
            <div className="file-list">
              <div className="card">
                <div className="card-header">
                  <span className="card-title">文件列表</span>
                  <span className="card-badge">{items.length} 个文件 · {bytes(totalSize)}</span>
                </div>
                <div className="file-scroll">
                  {items.length === 0 ? (
                    <div className="file-empty">
                      <span>尚未添加文件</span>
                      <span>拖放或点击上方区域添加</span>
                    </div>
                  ) : (
                    items.map((item) => {
                      const s = aiStatus[item.id];
                      return (
                        <div key={item.id} className="file-item animate-in">
                          <div className={`file-icon ${fileIconClass(item.ext)}`}>
                            {fileIconLabel(item.ext)}
                          </div>
                          <div className="file-info">
                            <div className="file-name">{item.name}{item.ext}</div>
                            <div className="file-meta">
                              {bytes(item.sizeBytes)}
                              {s?.stage ? ` · ${s.stage}` : ''}
                              {s?.error ? ` · ⚠ ${s.error}` : ''}
                              {s?.notePath ? ' · ✓' : ''}
                            </div>
                          </div>
                          <button
                            className="file-remove"
                            onClick={() => setItems(items.filter((x) => x.id !== item.id))}
                            title="移除"
                          >
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <line x1="18" y1="6" x2="6" y2="18" />
                              <line x1="6" y1="6" x2="18" y2="18" />
                            </svg>
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
                {items.length > 0 && (
                  <div style={{ marginTop: 8, display: 'flex', justifyContent: 'flex-end' }}>
                    <button className="btn-secondary" onClick={() => setItems([])} disabled={busy}>
                      清空列表
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right Column: mode + search + action + log */}
          <div className="work-right">
            {/* Mode + Search */}
            <div className="mode-selector">
              <button className={`mode-btn${mode === 'new' ? ' active' : ''}`} onClick={() => { setMode('new'); setSelectedNote(null); }}>
                新建笔记
              </button>
              <button className={`mode-btn${mode === 'append' ? ' active' : ''}`} onClick={() => setMode('append')}>
                追加到已有
              </button>
            </div>

            {mode === 'append' && !selectedNote && (
              <div className="search-section animate-in">
                <div className="search-input-wrap">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </svg>
                  <input
                    type="text"
                    placeholder="搜索已有笔记..."
                    value={searchQuery}
                    onChange={(e) => void onSearchNotes(e.target.value)}
                  />
                </div>
                {searchResults.length > 0 && (
                  <div className="search-results-list">
                    {searchResults.map((item) => (
                      <div
                        key={item.path}
                        className="search-results-item"
                        onClick={() => {
                          setSelectedNote(item);
                          setSearchQuery('');
                          setSearchResults([]);
                        }}
                      >
                        📄 {item.title}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {mode === 'append' && selectedNote && (
              <div className="selected-note animate-in">
                📄 {selectedNote.title}
                <button onClick={() => setSelectedNote(null)}>✕</button>
              </div>
            )}

            {/* Generate Button */}
            <div className="action-bar">
              <button
                className="btn-primary"
                disabled={!canGenerate || busy}
                onClick={() => void onGenerate()}
              >
                {busy ? '处理中...' : mode === 'append' ? '追加到笔记' : '生成 Markdown 笔记'}
              </button>
            </div>

            {/* Error */}
            {error && (
              <div className="error-banner animate-in">
                ⚠ {error}
              </div>
            )}

            {/* Activity Log */}
            {(results.length > 0 || Object.keys(aiStatus).length > 0) && (
              <div className="activity-log animate-in">
                <div className="card">
                  <div className="card-header">
                    <span className="card-title">活动日志</span>
                  </div>
                  <div className="log-scroll">
                    {results.map((r) => (
                      <div key={r.id} className="log-item">
                        <div className={`log-dot ${r.status}`} />
                        <div className="log-text">
                          <strong>{r.status === 'ok' ? '已导入' : '失败'}</strong>{' '}
                          {r.sourcePath?.split(/[/\\]/).pop() ?? ''}
                          {r.targetPath ? ` → ${r.targetPath.split(/[/\\]/).pop()}` : ''}
                        </div>
                      </div>
                    ))}
                    {Object.entries(aiStatus).map(([id, s]) => (
                      <div key={id} className="log-item">
                        <div className={`log-dot ${s.stage === 'done' ? 'ok' : s.stage === 'error' ? 'error' : 'pending'}`} />
                        <div className="log-text">
                          <strong>AI</strong> {s.stage}
                          {s.notePath ? ` → ${s.notePath.split(/[/\\]/).pop()}` : ''}
                          {s.message ? ` — ${s.message}` : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
