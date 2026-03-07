import { useEffect, useMemo, useState } from 'react';
import type { AiProgressEvent, AppSettings, DropItem, DropResult } from '../../../main/types';

interface Props {
  settings: AppSettings;
  onOpenSettings: () => void;
  onUpdateSettings: (s: AppSettings) => Promise<void>;
  isActive: boolean;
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

export function WorkPage({ settings, onOpenSettings, onUpdateSettings, isActive }: Props): JSX.Element {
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

  // 恢复输入状态
  const [lastItems, setLastItems] = useState<DropItem[]>([]);
  const [lastDescription, setLastDescription] = useState('');

  // 预览状态
  const [previewNotePath, setPreviewNotePath] = useState<string | null>(null);
  const [previewContent, setPreviewContent] = useState<string>('');
  // AI 正文预览弹窗
  const [showAiPreview, setShowAiPreview] = useState(false);
  const [aiPreviewBody, setAiPreviewBody] = useState<string>('');
  const [aiPreviewing, setAiPreviewing] = useState(false);

  const totalSize = useMemo(() => items.reduce((acc, item) => acc + item.sizeBytes, 0), [items]);

  // Listen to AI progress
  useEffect(() => {
    if (!window.workkb) return;
    const off = window.workkb.onAiProgress((ev: AiProgressEvent) => {
      setAiStatus((prev) => ({
        ...prev,
        [ev.itemId]: { stage: ev.stage, message: ev.message, notePath: ev.notePath, error: ev.error }
      }));
      if (ev.stage === 'done' && ev.notePath) {
        setPreviewNotePath(ev.notePath);
      }
    });
    return off;
  }, []);

  // 当产生需要预览的笔记路径时读取其内容
  useEffect(() => {
    if (!previewNotePath) {
      setPreviewContent('');
      return;
    }
    window.workkb.readNoteContent(previewNotePath).then((r) => {
      if (r.ok && r.data) {
        // Strip out YAML frontmatter for preview if any
        let content = r.data;
        const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
        if (match) {
          content = match[2];
        }
        setPreviewContent(content.trim() || '(笔记内容为空)');
      } else {
        setPreviewContent(`无法读取笔记内容: ${r.error || '未知错误'}`);
      }
    }).catch(err => {
      setPreviewContent(`读取报错: ${String(err)}`);
    });
  }, [previewNotePath]);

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
      // 处理改为顺序执行，避免批量拖入时高并发导致请求失败或限流
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        setAiStatus((prev) => ({ ...prev, [item.id]: { stage: 'pending', message: `排队中 (${i + 1}/${items.length})` } }));
        try {
          const r = await window.workkb.processAi(item, updatedSettings, description, mode === 'append' ? selectedNote?.path : undefined);
          if (!r.ok) {
            setAiStatus((prev) => ({ ...prev, [item.id]: { stage: 'done', message: '已生成（AI 未响应，使用回退模板）' } }));
          } else if (r.data?.notePath) {
            setPreviewNotePath(r.data?.notePath);
          }
        } catch (err) {
          setAiStatus((prev) => ({ ...prev, [item.id]: { stage: 'error', message: '处理发生异常' } }));
        }
      }

      // Text-only processing
      if (items.length === 0 && description.trim()) {
        const fakeId = 'text-only-' + Date.now();
        setAiStatus((prev) => ({ ...prev, [fakeId]: { stage: 'pending' } }));
        void window.workkb.processTextOnly(description, updatedSettings, mode === 'append' ? selectedNote?.path : undefined).then((r) => {
          if (r.ok) {
            setAiStatus((prev) => ({ ...prev, [fakeId]: { stage: 'done', notePath: r.data?.notePath } }));
            if (r.data?.notePath) setPreviewNotePath(r.data.notePath);
          } else {
            setAiStatus((prev) => ({ ...prev, [fakeId]: { stage: 'done', message: '已生成（AI 未响应，使用回退模板）' } }));
          }
        });
      }
    } catch (err) {
      console.error('onGenerate error:', err);
    }

    // 生成后保存输入并清空
    setLastItems(items);
    setLastDescription(description);
    setItems([]);
    setDescription('');
    setSelectedNote(null);
    setBusy(false);
  }

  async function onPreview(): Promise<void> {
    setAiPreviewing(true);
    setAiPreviewBody('');
    setShowAiPreview(true);

    const updatedSettings: AppSettings = {
      ...settings,
      aiToMd: {
        ...settings.aiToMd,
        enabled: true
      }
    };

    try {
      const firstItem = items.length > 0 ? items[0] : undefined;
      const textInput = items.length === 0 && description.trim() ? description : undefined;
      const res = await window.workkb.previewAi(firstItem, textInput, updatedSettings, description || undefined);
      if (res.ok && res.data) {
        setAiPreviewBody(res.data);
      } else {
        setAiPreviewBody(`预览失败: ${res.error || '未知错误'}`);
      }
    } catch (err) {
      setAiPreviewBody(`预览出错: ${String(err)}`);
    }
    setAiPreviewing(false);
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

  const [logExpanded, setLogExpanded] = useState(false);

  return (
    <div className={`work-page ${isActive ? '' : 'hidden'}`} id="workPage">
      {/* --- DROP ZONE + FILE QUEUE --- */}
      <div
        className={`drop-zone ${dragOver ? 'drag-over' : ''} ${items.length > 0 ? 'has-files' : ''}`}
        id="dropZone"
        onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setDragOver(true); }}
        onDragEnter={(e) => { e.preventDefault(); e.stopPropagation(); setDragOver(true); }}
        onDragLeave={(e) => { e.preventDefault(); e.stopPropagation(); setDragOver(false); }}
        onDrop={handleDrop}
      >
        {items.length === 0 ? (
          <>
            <div className="drop-icon-ring" onClick={() => void onSelectFiles()}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
                <path d="M12 3v12M8 11l4 4 4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M4 17v1a3 3 0 003 3h10a3 3 0 003-3v-1" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </div>
            <div className="drop-text">
              <h3>{dragOver ? '松开以添加文件' : '拖放文件到此处'}</h3>
              <p>支持 PDF、Word、图片等 · 或 <span>点击选择文件</span></p>
            </div>
            <div className="drop-filetags">
              <span className="filetag">.pdf</span>
              <span className="filetag">.docx</span>
              <span className="filetag">.jpg</span>
              <span className="filetag">.md</span>
            </div>
          </>
        ) : (
          <div className="drop-zone-files">
            <div className="drop-zone-header">
              <div className="field-label">队列文件 <span style={{ color: 'var(--text-3)' }}>· {items.length}， 共 {bytes(totalSize)}</span></div>
              <button className="ghost-btn" onClick={() => setItems([])}>清空</button>
            </div>
            <div className="file-tiles">
              {items.map((item) => {
                const s = aiStatus[item.id];
                const statusClass = s?.stage === 'done' ? 'ok' : s?.stage === 'error' ? 'error' : s?.stage ? 'pending' : '';
                return (
                  <div className={`file-tile ${statusClass}`} key={item.id} title={`${item.name}${item.ext}`}>
                    <div className="file-tile-icon">{fileIconLabel(item.ext)}</div>
                    <div className="file-tile-name">{item.name}</div>
                    <button className="file-tile-remove" onClick={(e) => { e.stopPropagation(); setItems(items.filter(x => x.id !== item.id)); }}>
                      <svg width="8" height="8" viewBox="0 0 10 10" fill="none">
                        <path d="M1 1l8 8M9 1L1 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                      </svg>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* --- MAIN AREA: Text + Log (side by side) --- */}
      <div className="work-main-area">
        <div className="work-textarea">
          <div className="input-header">
            <div className="field-label">AI 指示 / 附加笔记</div>
            {error && <span className="error-text">{error}</span>}
          </div>
          <textarea
            className="desc-textarea"
            placeholder="输入 AI 处理提示词、自定义指令，或直接粘贴长文本内容..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        <div className="work-logbar">
          <div className="logbar-header">
            <div className="logbar-title">活动日志</div>
            <span className="logbar-count">{results.length + Object.keys(aiStatus).length} 条</span>
          </div>
          <div className="log-entries">
            {results.map((r) => (
              <div key={r.id} className={`log-entry ${r.status === 'ok' ? 'ok' : 'error'}`}>
                <span className="log-time">{new Date().toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit' })}</span>
                <div className="log-dot"></div>
                <span className="log-text">
                  {r.sourcePath?.split(/[/\\]/).pop() ?? ''} — {r.status === 'ok' ? '已导入' : '导入失败'}
                </span>
              </div>
            ))}
            {Object.entries(aiStatus).map(([id, s]) => {
              const stageClass = s.stage === 'done' ? 'ok' : s.stage === 'error' ? 'error' : 'pending';
              const stageLabel = (stage: string): string => {
                switch (stage) {
                  case 'pending': return '等待处理';
                  case 'extracting': return '文本提取中...';
                  case 'ai_processing': return 'AI 解析中...';
                  case 'indexing_notes': return '索引笔记...';
                  case 'writing_note': return '写入笔记';
                  case 'done': return '已完成';
                  case 'error': return '处理出错';
                  default: return stage;
                }
              };
              const displayText = s.message || stageLabel(s.stage);
              return (
                <div key={id} className={`log-entry ${stageClass}`}>
                  <span className="log-time">{new Date().toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit' })}</span>
                  <div className="log-dot"></div>
                  <span className="log-text">{displayText}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* --- SIDEBAR --- */}
      <div className="work-sidebar">
        {/* 当前规则 Badge */}
        <div className="sidebar-section">
          <div className="field-label">当前规则</div>
          <div
            className="selected-badge"
            style={{ cursor: 'pointer', background: 'var(--teal-dim)', color: 'var(--teal)', border: '1px solid var(--teal)' }}
            onClick={() => onOpenSettings()}
            title="点击进入设置页修改规则"
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" style={{ marginRight: '6px' }}>
              <path d="M2.5 10.5h7M3.5 2h5A1.5 1.5 0 0110 3.5v7H2v-7A1.5 1.5 0 013.5 2z" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="badge-name" style={{ fontWeight: 600 }}>{settings.aiToMd.ruleFile || '未选择规则'}</span>
          </div>
        </div>

        <div className="sidebar-section">
          <div className="field-label">输出模式</div>
          <div className="mode-segment">
            <button className={`seg-btn ${mode === 'new' ? 'active' : ''}`} onClick={() => { setMode('new'); setSelectedNote(null); }}>新建</button>
            <button className={`seg-btn ${mode === 'append' ? 'active' : ''}`} onClick={() => setMode('append')}>追加</button>
          </div>
        </div>

        <div className={`sidebar-section search-wrap ${mode === 'append' ? 'open' : ''}`}>
          <div className="field-label">搜索目标笔记</div>
          {!selectedNote ? (
            <div className="search-input-wrap">
              <svg className="search-icon" width="12" height="12" viewBox="0 0 12 12" fill="none">
                <circle cx="5" cy="5" r="3.5" stroke="currentColor" strokeWidth="1.4" />
                <path d="M7.5 7.5L10 10" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
              </svg>
              <input
                className="search-input"
                placeholder="搜索笔记标题..."
                value={searchQuery}
                onChange={(e) => void onSearchNotes(e.target.value)}
              />
            </div>
          ) : (
            <div className="selected-badge">
              <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                <path d="M1 5.5h9M6.5 2l3.5 3.5L6.5 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="badge-name">{selectedNote.title}</span>
              <button className="badge-close" onClick={() => setSelectedNote(null)}>×</button>
            </div>
          )}
          {searchResults.length > 0 && (
            <div className="search-results">
              {searchResults.map(res => (
                <div key={res.path} className="search-result-item" onClick={() => { setSelectedNote(res); setSearchQuery(''); setSearchResults([]); }}>
                  <div className="note-dot"></div>{res.title}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="sidebar-spacer"></div>

        <div className="sidebar-actions">
          {(lastItems.length > 0 || lastDescription.length > 0) && items.length === 0 && !description ? (
            <button
              className="ghost-btn"
              style={{ width: '40px', padding: 0 }}
              disabled={busy}
              onClick={() => { setItems(lastItems); setDescription(lastDescription); }}
              title="恢复上次的输入以重新生成"
            >
              ↺
            </button>
          ) : null}
          <button
            className="preview-btn"
            disabled={!canGenerate || busy || aiPreviewing}
            onClick={() => void onPreview()}
            title="预览 AI 处理后的正文"
          >
            {aiPreviewing ? (
              <div className="spinner" style={{ width: 14, height: 14 }}></div>
            ) : (
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" />
                <circle cx="8" cy="8" r="2.5" fill="currentColor" />
              </svg>
            )}
          </button>
          <button className={`action-btn ${busy ? 'loading' : ''}`} disabled={!canGenerate || busy} onClick={() => void onGenerate()}>
            <div className="btn-inner">
              {busy ? <div className="spinner"></div> : (
                <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
                  <path d="M2 7.5h11M8.5 3L13 7.5 8.5 12" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
              <span>{busy ? '处理中...' : (mode === 'new' ? '生成笔记' : '追加笔记')}</span>
            </div>
          </button>
        </div>
      </div>

      {/* AI 正文预览弹窗 */}
      {showAiPreview && (
        <div className="preview-modal-overlay" onClick={() => { setShowAiPreview(false); setAiPreviewBody(''); }}>
          <div className="preview-modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="preview-modal-header">
              <h3 style={{ margin: 0, fontSize: '15px' }}>AI 处理预览</h3>
              <button
                className="close-btn"
                onClick={() => { setShowAiPreview(false); setAiPreviewBody(''); }}
                style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '18px', color: 'var(--text-2)' }}
              >
                ×
              </button>
            </div>
            <div className="preview-modal-body" style={{ padding: '16px', maxHeight: '55vh', overflowY: 'auto', background: 'var(--bg-1)', borderRadius: '4px', whiteSpace: 'pre-wrap', fontFamily: 'monospace', fontSize: '13px', lineHeight: 1.6 }}>
              {aiPreviewBody || '正在调用 AI 处理中...'}
            </div>
            <div style={{ padding: '12px 18px', borderTop: '1px solid var(--border-card)', display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
              <button className="browse-btn" onClick={() => { setShowAiPreview(false); setAiPreviewBody(''); }}>关闭</button>
              <button className="action-btn" style={{ width: 'auto', padding: '8px 20px', fontSize: '13px' }} disabled={!aiPreviewBody} onClick={() => { setShowAiPreview(false); setAiPreviewBody(''); void onGenerate(); }}>生成笔记</button>
            </div>
          </div>
        </div>
      )}

      {/* 笔记结果预览弹窗 */}
      {previewNotePath && (
        <div className="preview-modal-overlay" onClick={() => { setPreviewNotePath(null); setPreviewContent(''); }}>
          <div className="preview-modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="preview-modal-header">
              <h3 style={{ margin: 0, fontSize: '15px' }}>生成结果</h3>
              <button
                className="close-btn"
                onClick={() => { setPreviewNotePath(null); setPreviewContent(''); }}
                style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '18px', color: 'var(--text-2)' }}
              >
                ×
              </button>
            </div>
            <div className="preview-modal-body" style={{ padding: '16px', maxHeight: '60vh', overflowY: 'auto', background: 'var(--bg-1)', borderRadius: '4px', whiteSpace: 'pre-wrap', fontFamily: 'monospace', fontSize: '13px', lineHeight: 1.5 }}>
              {previewContent || '加载正文中...'}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
