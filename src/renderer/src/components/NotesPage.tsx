import { useEffect, useState, useMemo } from 'react';
import { marked } from 'marked';
import type { AppSettings } from '../../../main/types';

interface NoteItem {
  title: string;
  absPath: string;
  relPathFromRoot: string;
  tags?: string[];
  created?: string;
  summary?: string;
}

export function NotesPage({ settings }: { settings: AppSettings }): JSX.Element {
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedNote, setSelectedNote] = useState<NoteItem | null>(null);
  const [previewContent, setPreviewContent] = useState<string>('');
  const [loadingPreview, setLoadingPreview] = useState(false);

  async function loadNotes() {
    if (!settings.aiToMd.notesRoot) {
      setError('未配置 Notes Root');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await window.workkb.listNotes(settings.aiToMd.notesRoot);
      if (res.ok && res.data) {
        setNotes(res.data);
      } else {
        setError(res.error || '无法加载笔记列表');
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadNotes();
  }, [settings.aiToMd.notesRoot]);

  useEffect(() => {
    if (!selectedNote) {
      setPreviewContent('');
      return;
    }
    setLoadingPreview(true);
    window.workkb
      .readNoteContent(selectedNote.absPath)
      .then((res) => {
        if (res.ok && res.data) {
          // Remove frontmatter for better preview
          let content = res.data;
          const match = content.match(/^---\n[\s\S]*?\n---\n([\s\S]*)$/);
          if (match) {
            content = match[1];
          }
          setPreviewContent(content.trim() || '(笔记内容为空)');
        } else {
          setPreviewContent(`读取失败: ${res.error}`);
        }
      })
      .catch((err) => {
        setPreviewContent(`读取报错: ${String(err)}`);
      })
      .finally(() => {
        setLoadingPreview(false);
      });
  }, [selectedNote]);

  async function handleDelete(note: NoteItem, e: React.MouseEvent) {
    e.stopPropagation();
    if (!window.confirm(`确定删除笔记 "${note.title}" 吗？此操作不可恢复。`)) return;
    try {
      const res = await window.workkb.deleteNote(note.absPath);
      if (res.ok) {
        if (selectedNote?.absPath === note.absPath) {
          setSelectedNote(null);
        }
        await loadNotes();
      } else {
        alert('删除失败: ' + res.error);
      }
    } catch (err) {
      alert('删除失败: ' + String(err));
    }
  }

  // 计算过滤后的列表
  const filteredNotes = useMemo(() => {
    if (!searchQuery.trim()) return notes;
    const q = searchQuery.toLowerCase();
    return notes.filter((n) => {
      if (n.title.toLowerCase().includes(q)) return true;
      if (n.tags && n.tags.some((t) => t.toLowerCase().includes(q))) return true;
      if (n.relPathFromRoot.toLowerCase().includes(q)) return true;
      return false;
    });
  }, [notes, searchQuery]);

  return (
    <div style={{ display: 'flex', height: '100%', overflow: 'hidden', background: 'var(--bg-0)' }}>
      {/* 笔记列表面板 */}
      <div
        style={{
          width: '320px',
          borderRight: '1px solid var(--border-card)',
          display: 'flex',
          flexDirection: 'column',
          background: 'var(--bg-1)'
        }}
      >
        <div style={{ padding: '16px', borderBottom: '1px solid var(--border-card)' }}>
          <h2 style={{ fontSize: '18px', fontWeight: 600, margin: '0 0 12px 0' }}>我的笔记</h2>
          <div style={{ display: 'flex', gap: '8px' }}>
            <input
              type="text"
              placeholder="搜索标题、标签或路径..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="settings-input"
              style={{ flex: 1 }}
            />
            <button
              className="settings-btn"
              onClick={() => void loadNotes()}
              style={{ padding: '0 8px' }}
              title="刷新"
            >
              ↻
            </button>
          </div>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '12px' }}>
          {loading ? (
            <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-3)' }}>加载中...</div>
          ) : error ? (
            <div style={{ padding: '20px', color: 'var(--red)', fontSize: '13px' }}>{error}</div>
          ) : filteredNotes.length === 0 ? (
            <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-3)' }}>无记录</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {filteredNotes.map((note) => (
                <div
                  key={note.absPath}
                  onClick={() => setSelectedNote(note)}
                  style={{
                    padding: '12px',
                    borderRadius: 'var(--radius)',
                    background: selectedNote?.absPath === note.absPath ? 'var(--primary-dim)' : 'var(--bg-0)',
                    border: `1px solid ${selectedNote?.absPath === note.absPath ? 'var(--primary)' : 'var(--border-card)'}`,
                    cursor: 'pointer',
                    transition: 'all 0.2s'
                  }}
                  className="note-card"
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <h4
                      style={{
                        margin: '0 0 6px 0',
                        fontSize: '14px',
                        color: selectedNote?.absPath === note.absPath ? 'var(--primary)' : 'var(--text-1)',
                        wordBreak: 'break-all',
                        lineHeight: 1.4
                      }}
                    >
                      {note.title}
                    </h4>
                    <button
                      onClick={(e) => handleDelete(note, e)}
                      title="删除"
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--text-3)',
                        cursor: 'pointer',
                        padding: '2px 4px',
                        fontSize: '12px'
                      }}
                      className="note-delete-btn"
                    >
                      ✕
                    </button>
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-3)', marginBottom: '8px', fontFamily: 'var(--font-mono)' }}>
                    {note.relPathFromRoot}
                  </div>
                  {note.tags && note.tags.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginBottom: '8px' }}>
                      {note.tags.slice(0, 3).map((t) => (
                        <span key={t} style={{ fontSize: '10px', background: 'var(--bg-2)', color: 'var(--text-2)', padding: '2px 6px', borderRadius: '8px' }}>
                          #{t}
                        </span>
                      ))}
                      {note.tags.length > 3 && <span style={{ fontSize: '10px', color: 'var(--text-3)' }}>...</span>}
                    </div>
                  )}
                  {note.summary && (
                    <div style={{ fontSize: '12px', color: 'var(--text-2)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                      {note.summary}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 笔记预览区域 */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: 'var(--bg-0)', overflow: 'hidden' }}>
        {selectedNote ? (
          <>
            <div style={{ padding: '20px', borderBottom: '1px solid var(--border-card)', background: 'var(--bg-1)' }}>
              <h1 style={{ margin: '0 0 8px 0', fontSize: '24px', color: 'var(--text-0)' }}>{selectedNote.title}</h1>
              <div style={{ display: 'flex', gap: '16px', fontSize: '12px', color: 'var(--text-3)' }}>
                <span>📁 {selectedNote.relPathFromRoot}</span>
                {selectedNote.created && <span>🕒 {selectedNote.created}</span>}
              </div>
            </div>
            <div style={{ flex: 1, padding: '24px', overflowY: 'auto' }}>
              {loadingPreview ? (
                <div style={{ color: 'var(--text-3)' }}>读取中...</div>
              ) : (
                <div className="markdown-preview" dangerouslySetInnerHTML={{ __html: marked(previewContent) }} />
              )}
            </div>
          </>
        ) : (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-3)' }}>
            在左侧选择笔记以预览内容
          </div>
        )}
      </div>
    </div>
  );
}
