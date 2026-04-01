import { useEffect, useMemo, useState } from 'react';
import { marked } from 'marked';
import type { AiProgressEvent, AppSettings, DropItem, DropResult } from '../../../main/types';
import { EditConfirmPanel } from './EditConfirmPanel';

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
  const [aiStatus, setAiStatus] = useState<
    Record<string, { stage: string; message?: string; notePath?: string; error?: string; partialText?: string }>
  >({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [description, setDescription] = useState('');
  const [mode, setMode] = useState<'new' | 'append'>('new');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{ title: string; path: string }[]>([]);
  const [selectedNote, setSelectedNote] = useState<{ title: string; path: string } | null>(null);
  const [ruleFiles, setRuleFiles] = useState<string[]>([]);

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

  // 编辑确认数据
  const [confirmData, setConfirmData] = useState<{
    metadata: any;
    related: any[];
    attachmentPaths?: string[];
    appendTarget?: string;
  } | null>(null);

  const totalSize = useMemo(() => items.reduce((acc, item) => acc + item.sizeBytes, 0), [items]);

  // Listen to AI progress
  useEffect(() => {
    if (!window.workkb) return;
    const off = window.workkb.onAiProgress((ev: AiProgressEvent) => {
      setAiStatus((prev) => ({
        ...prev,
        [ev.itemId]: { stage: ev.stage, message: ev.message, notePath: ev.notePath, error: ev.error, partialText: ev.partialText }
      }));
      if (ev.stage === 'done' && ev.notePath) {
        setPreviewNotePath(ev.notePath);
      }
    });
    return off;
  }, []);

  // 加载最近的 4 个规则文件
  useEffect(() => {
    if (!settings.aiToMd.notesRoot || !window.workkb) return;
    void (async () => {
      const res = await window.workkb.listRuleFiles(settings.aiToMd.notesRoot);
      if (res.ok && res.data) {
        setRuleFiles(res.data.slice(0, 4));
      }
    })();
  }, [settings.aiToMd.notesRoot, settings.aiToMd.ruleFile]);

  // 切换规则文件时，读取 frontmatter 并应用其中的目录配置
  async function switchRuleFile(rf: string): Promise<void> {
    // 先更新 ruleFile
    const newAi = { ...settings.aiToMd, ruleFile: rf };
    // 尝试读取规则文件的 frontmatter 以同步目录配置
    if (settings.aiToMd.notesRoot && window.workkb) {
      try {
        const res = await window.workkb.readRule(settings.aiToMd.notesRoot, rf);
        if (res.ok && res.data) {
          const match = res.data.match(/^---\r?\n([\s\S]*?)\r?\n---/);
          if (match) {
            const fm = match[1];
            const newNotesRoot = (
              fm.match(/notesRoot:\s*"(.*?)"/)?.[1] ||
              fm.match(/notesRoot:\s*([^"\r\n]+)/)?.[1] ||
              ''
            ).trim();
            const newDestDir = (
              fm.match(/destinationDir:\s*"(.*?)"/)?.[1] ||
              fm.match(/destinationDir:\s*([^"\r\n]+)/)?.[1] ||
              ''
            ).trim();
            const newCategory = (
              fm.match(/notesCategory:\s*"(.*?)"/)?.[1] ||
              fm.match(/notesCategory:\s*([^"\r\n]+)/)?.[1] ||
              ''
            ).trim();
            if (newNotesRoot) newAi.notesRoot = newNotesRoot;
            if (newCategory) newAi.notesCategory = newCategory;
            const newSettings: AppSettings = {
              ...settings,
              ...(newDestDir ? { destinationDir: newDestDir } : {}),
              aiToMd: newAi
            };
            await onUpdateSettings(newSettings);
            return;
          }
        }
      } catch {
        // 读取失败则只更新 ruleFile
      }
    }
    await onUpdateSettings({ ...settings, aiToMd: newAi });
  }


  // 当产生需要预览的笔记路径时读取其内容
  useEffect(() => {
    if (!previewNotePath) {
      setPreviewContent('');
      return;
    }
    window.workkb
      .readNoteContent(previewNotePath)
      .then((r) => {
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
      })
      .catch((err) => {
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
      const res = await window.workkb.searchNotes(q, settings.aiToMd.notesRoot);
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

      // 提取 metadata 并等待确认
      const res = await window.workkb.generateMetadata(
        items.length > 0 ? items : undefined,
        items.length === 0 ? description.trim() : undefined,
        updatedSettings,
        description.trim() || undefined
      );

      if (!res.ok) {
        setError(res.error || 'AI 解析未返回有效数据');
        setBusy(false);
        return;
      }

      setConfirmData({
        metadata: res.data.metadata,
        related: res.data.related,
        attachmentPaths: res.data.attachmentPaths,
        appendTarget: mode === 'append' ? selectedNote?.path : undefined
      });

      // 保存本次生成的数据现场
      setLastItems([...items]);
      setLastDescription(description);
      // 清空当前列表
      setItems([]);
      setDescription('');
      setSelectedNote(null);
      setBusy(false);
    } catch (err) {
      console.error('onGenerate error:', err);
      setError(`处理异常: ${String(err)}`);
      setBusy(false);
    }
  }

  async function handleConfirmWrite(editedMetadata: any): Promise<void> {
    if (!confirmData) return;
    setBusy(true);
    setConfirmData(null);
    try {
      const res = await window.workkb.confirmWrite(
        editedMetadata,
        settings,
        confirmData.related,
        lastItems.length > 0 ? lastItems : undefined,
        confirmData.attachmentPaths,
        lastDescription.trim() || undefined,
        confirmData.appendTarget
      );
      if (res.ok && res.data) {
        setPreviewNotePath(res.data.notePath);
      } else {
        setError(res.error || '写入笔记失败');
      }
    } catch (err) {
      setError(`写入异常: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  function handleSkipConfirm(): void {
    if (confirmData) {
      void handleConfirmWrite(confirmData.metadata);
    }
  }

  function handleCancelConfirm(): void {
    setConfirmData(null);
    // 恢复现场
    setItems(lastItems);
    setDescription(lastDescription);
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
      const itemsArg = items.length > 0 ? items : undefined;
      const textInput = description.trim() || undefined;
      const res = await window.workkb.previewAi(itemsArg, textInput, updatedSettings, description || undefined);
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
        if (p) {
          paths.push(p);
          continue;
        }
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
    <div className={`main-container ${isActive ? '' : 'hidden'}`} id="workPage">
      {/* 左侧列 */}
      <div className="left-column">
        {/* --- DROP ZONE + FILE QUEUE --- */}
        <div
          className={`dropzone ${dragOver ? 'drag-over' : ''} ${items.length > 0 ? 'has-files' : ''}`}
          id="dropZone"
          onClick={() => {
            if (items.length === 0) void onSelectFiles();
          }}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setDragOver(true);
          }}
          onDragEnter={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setDragOver(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setDragOver(false);
          }}
          onDrop={handleDrop}
        >
          {items.length === 0 ? (
            <>
              <div className="dropzone-icon">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M12 3v12M8 11l4 4 4-4"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M4 17v1a3 3 0 003 3h10a3 3 0 003-3v-1"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                </svg>
              </div>
              <div className="dropzone-text">
                <h3>{dragOver ? '松开以添加文件' : '拖放文件到此处'}</h3>
                <p>
                  支持 PDF、Word、图片等 · 或 <span>点击选择文件</span>
                </p>
              </div>
            </>
          ) : (
            <div className="file-tiles" style={{ width: '100%' }}>
              {items.map((item) => {
                const s = aiStatus[item.id];
                const statusClass =
                  s?.stage === 'done' ? 'ok' : s?.stage === 'error' ? 'error' : s?.stage ? 'pending' : '';
                return (
                  <div className={`file-tile ${statusClass}`} key={item.id} title={`${item.name}${item.ext}`}>
                    <div className="file-tile-icon">{fileIconLabel(item.ext)}</div>
                    <div className="file-tile-name">{item.name}</div>
                    <button
                      className="file-tile-remove"
                      onClick={(e) => {
                        e.stopPropagation();
                        setItems(items.filter((x) => x.id !== item.id));
                      }}
                    >
                      <svg width="8" height="8" viewBox="0 0 10 10" fill="none">
                        <path d="M1 1l8 8M9 1L1 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                      </svg>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* --- MAIN AREA: Text + Log (side by side) --- */}
        <div className="bottom-area">
          <div className="panel">
            <div className="panel-header">
              <span className="panel-title">AI 指令（高优先级）</span>
              {error && (
                <span className="error-text" style={{ fontSize: '11px', color: 'var(--red)' }}>
                  {error}
                </span>
              )}
            </div>
            <div className="panel-body">
              <textarea
                className="textarea"
                placeholder="输入 AI 处理指令（优先级高于规则文件）或直接粘贴长文本内容..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
          </div>
          <div className="panel">
            <div className="panel-header">
              <span className="panel-title">活动日志</span>
              <span className="panel-badge">{results.length + Object.keys(aiStatus).length} 条</span>
            </div>
            <div className="panel-body">
              {results.map((r) => (
                <div key={r.id} className={`log-item ${r.status === 'ok' ? 'success' : 'error'}`}>
                  <span className="log-time">
                    {new Date().toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit' })}
                  </span>
                  <div className="log-dot"></div>
                  <span className="log-text">
                    {r.sourcePath?.split(/[/\\]/).pop() ?? ''} — {r.status === 'ok' ? '已导入' : '导入失败'}
                  </span>
                </div>
              ))}
              {Object.entries(aiStatus).map(([id, s]) => {
                const stageClass = s.stage === 'done' ? 'success' : s.stage === 'error' ? 'error' : 'pending';
                const stageLabel = (stage: string): string => {
                  switch (stage) {
                    case 'pending':
                      return '等待处理';
                    case 'extracting':
                      return '文本提取中...';
                    case 'ai_processing':
                      return 'AI 解析中...';
                    case 'ai_streaming':
                      return 'AI 流式输出中...';
                    case 'indexing_notes':
                      return '索引笔记...';
                    case 'writing_note':
                      return '写入笔记';
                    case 'done':
                      return '已完成';
                    case 'error':
                      return '处理出错';
                    default:
                      return stage;
                  }
                };
                const displayText = s.message || stageLabel(s.stage);
                const partialSnippet = s.partialText
                  ? s.partialText.slice(-120)
                  : '';
                return (
                  <div key={id} className={`log-item ${stageClass}`}>
                    <span className="log-time">
                      {new Date().toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <div className="log-dot"></div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <span className="log-text">{displayText}</span>
                      {partialSnippet && (
                        <div
                          style={{
                            marginTop: '4px',
                            fontSize: '10px',
                            fontFamily: 'var(--font-mono)',
                            color: 'var(--text-3)',
                            whiteSpace: 'pre-wrap',
                            wordBreak: 'break-all',
                            maxHeight: '40px',
                            overflow: 'hidden'
                          }}
                        >
                          …{partialSnippet}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>{' '}
      {/* 闭合 left-column */}
      {/* --- SIDEBAR --- */}
      <aside className="sidebar">
        {/* 当前规则 Badge */}
        <div className="sidebar-section">
          <div
            className="section-label"
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
          >
            <span>当前规则</span>
            <span style={{ cursor: 'pointer', color: 'var(--primary)' }} onClick={() => onOpenSettings()}>
              设 置
            </span>
          </div>

          <div
            className="tags"
            style={{ marginBottom: '10px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}
          >
            {ruleFiles.map((rf) => {
              const isActive = settings.aiToMd.ruleFile === rf;
              return (
                <div
                  key={rf}
                  onClick={() => void switchRuleFile(rf)}
                  style={{
                    padding: '6px 8px',
                    fontSize: '11px',
                    borderRadius: 'var(--radius-sm)',
                    border: isActive ? '1px solid var(--primary)' : '1px solid transparent',
                    background: isActive ? 'var(--primary-glow)' : 'var(--bg-2)',
                    color: isActive ? 'var(--primary)' : 'var(--text-3)',
                    cursor: 'pointer',
                    textAlign: 'center',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    fontWeight: isActive ? 600 : 400,
                    opacity: isActive ? 1 : 0.6,
                    transition: 'var(--transition)'
                  }}
                  title={rf}
                >
                  {rf.replace(/\.md$/i, '')}
                </div>
              );
            })}
          </div>

          <div
            className="badge"
            style={{
              width: '100%',
              justifyContent: 'center',
              background: 'var(--teal-dim)',
              color: 'var(--teal)',
              border: '1px dashed var(--teal-light)',
              cursor: 'default'
            }}
            title="当前选中的规则文件"
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" style={{ marginRight: '6px' }}>
              <path
                d="M2.5 10.5h7M3.5 2h5A1.5 1.5 0 0110 3.5v7H2v-7A1.5 1.5 0 013.5 2z"
                stroke="currentColor"
                strokeWidth="1.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="badge-name" style={{ fontWeight: 600 }}>
              {settings.aiToMd.ruleFile || '未选择规则'}
            </span>
          </div>
        </div>

        <div className="sidebar-section">
          <div className="section-label">输出模式</div>
          <div className="mode-toggle">
            <button
              className={`mode-btn ${mode === 'new' ? 'active' : ''}`}
              onClick={() => {
                setMode('new');
                setSelectedNote(null);
              }}
            >
              新建笔记
            </button>
            <button className={`mode-btn ${mode === 'append' ? 'active' : ''}`} onClick={() => setMode('append')}>
              追加内容
            </button>
          </div>
        </div>

        <div className={`sidebar-section search-wrap ${mode === 'append' ? 'open' : ''}`}>
          <div className="section-label">搜索目标笔记</div>
          {!selectedNote ? (
            <div className="search-input-wrap">
              <input
                className="search-input"
                style={{ paddingLeft: '12px' }}
                placeholder="搜索笔记标题..."
                value={searchQuery}
                onChange={(e) => void onSearchNotes(e.target.value)}
              />
            </div>
          ) : (
            <div className="selected-badge">
              <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                <path
                  d="M1 5.5h9M6.5 2l3.5 3.5L6.5 9"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span className="badge-name">{selectedNote.title}</span>
              <button className="badge-close" onClick={() => setSelectedNote(null)}>
                ×
              </button>
            </div>
          )}
          {searchResults.length > 0 && (
            <div className="search-results">
              {searchResults.map((res) => (
                <div
                  key={res.path}
                  className="search-result-item"
                  onClick={() => {
                    setSelectedNote(res);
                    setSearchQuery('');
                    setSearchResults([]);
                  }}
                >
                  <div className="note-dot"></div>
                  {res.title}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="actions">
          {(lastItems.length > 0 || lastDescription.length > 0) && items.length === 0 && !description ? (
            <button
              className="ghost-btn"
              style={{ width: '40px', height: '40px', padding: 0 }}
              disabled={busy}
              onClick={() => {
                setItems(lastItems);
                setDescription(lastDescription);
              }}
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
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
                <circle cx="9" cy="9" r="7" stroke="currentColor" strokeWidth="1.5" />
                <circle cx="9" cy="9" r="3" fill="currentColor" />
              </svg>
            )}
          </button>
          <button
            className={`action-btn ${busy ? 'loading' : ''}`}
            disabled={!canGenerate || busy}
            onClick={() => void onGenerate()}
          >
            {busy ? (
              <div className="spinner"></div>
            ) : (
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <path
                  d="M3 8h10M9 4l6 4-6 4"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
            {busy ? '处理中...' : mode === 'new' ? '生成笔记' : '追加笔记'}
          </button>
        </div>
      </aside>
      {/* AI 正文预览弹窗 */}
      {showAiPreview && (
        <div
          className="preview-modal-overlay"
          onClick={() => {
            setShowAiPreview(false);
            setAiPreviewBody('');
          }}
        >
          <div className="preview-modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="preview-modal-header">
              <h3 style={{ margin: 0, fontSize: '15px' }}>AI 处理预览</h3>
              <button
                className="close-btn"
                onClick={() => {
                  setShowAiPreview(false);
                  setAiPreviewBody('');
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: '18px',
                  color: 'var(--text-2)'
                }}
              >
                ×
              </button>
            </div>
            <div
              className="preview-modal-body markdown-preview"
              style={{
                padding: '16px',
                maxHeight: '55vh',
                overflowY: 'auto',
                background: 'var(--bg-1)',
                borderRadius: '4px'
              }}
              dangerouslySetInnerHTML={{
                __html: aiPreviewBody
                  ? marked(aiPreviewBody)
                  : '<p style="color: var(--text-3)">正在调用 AI 处理中...</p>'
              }}
            />
            <div
              style={{
                padding: '12px 18px',
                borderTop: '1px solid var(--border-card)',
                display: 'flex',
                gap: '8px',
                justifyContent: 'flex-end'
              }}
            >
              <button
                className="browse-btn"
                onClick={() => {
                  setShowAiPreview(false);
                  setAiPreviewBody('');
                }}
              >
                关闭
              </button>
              <button
                className="action-btn"
                style={{ width: 'auto', padding: '8px 20px', fontSize: '13px' }}
                disabled={!aiPreviewBody}
                onClick={() => {
                  setShowAiPreview(false);
                  setAiPreviewBody('');
                  void onGenerate();
                }}
              >
                生成笔记
              </button>
            </div>
          </div>
        </div>
      )}
      {/* 笔记结果预览弹窗 */}
      {previewNotePath && (
        <div
          className="preview-modal-overlay"
          onClick={() => {
            setPreviewNotePath(null);
            setPreviewContent('');
          }}
        >
          <div className="preview-modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="preview-modal-header">
              <h3 style={{ margin: 0, fontSize: '15px' }}>生成结果</h3>
              <button
                className="close-btn"
                onClick={() => {
                  setPreviewNotePath(null);
                  setPreviewContent('');
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: '18px',
                  color: 'var(--text-2)'
                }}
              >
                ×
              </button>
            </div>
            <div
              className="preview-modal-body markdown-preview"
              style={{
                padding: '16px',
                maxHeight: '60vh',
                overflowY: 'auto',
                background: 'var(--bg-1)',
                borderRadius: '4px'
              }}
              dangerouslySetInnerHTML={{
                __html: previewContent ? marked(previewContent) : '<p style="color: var(--text-3)">加载正文中...</p>'
              }}
            />
          </div>
        </div>
      )}

      {/* 编辑确认面板 */}
      {confirmData && (
        <EditConfirmPanel
          metadata={confirmData.metadata}
          onConfirm={handleConfirmWrite}
          onCancel={handleCancelConfirm}
          onSkip={handleSkipConfirm}
          targetFolder={settings.aiToMd.notesRoot}
        />
      )}
    </div>
  );
}
