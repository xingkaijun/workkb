import { useEffect, useState, useMemo, useCallback } from 'react';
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

/* ── 目录树结构 ── */
interface TreeNode {
  name: string;
  path: string; // 相对路径前缀
  children: TreeNode[];
  notes: NoteItem[];
}

function buildTree(notes: NoteItem[]): TreeNode {
  const root: TreeNode = { name: '', path: '', children: [], notes: [] };

  for (const note of notes) {
    const parts = note.relPathFromRoot.replace(/\\/g, '/').split('/');
    const fileName = parts.pop()!; // 最后一段是文件名
    let current = root;

    for (const part of parts) {
      let child = current.children.find((c) => c.name === part);
      if (!child) {
        child = {
          name: part,
          path: current.path ? `${current.path}/${part}` : part,
          children: [],
          notes: []
        };
        current.children.push(child);
      }
      current = child;
    }
    current.notes.push(note);
  }

  // 递归排序：文件夹在前，笔记在后
  function sortTree(node: TreeNode): void {
    node.children.sort((a, b) => a.name.localeCompare(b.name));
    node.notes.sort((a, b) => a.title.localeCompare(b.title));
    node.children.forEach(sortTree);
  }
  sortTree(root);

  return root;
}

/* ── 文件夹节点组件 ── */
function FolderNode({
  node,
  level,
  selectedPath,
  expandedPaths,
  onToggleFolder,
  onSelectNote,
  searchQuery
}: {
  node: TreeNode;
  level: number;
  selectedPath: string | null;
  expandedPaths: Set<string>;
  onToggleFolder: (path: string) => void;
  onSelectNote: (note: NoteItem) => void;
  searchQuery: string;
}): JSX.Element {
  const isExpanded = expandedPaths.has(node.path);
  const hasContent = node.children.length > 0 || node.notes.length > 0;
  const totalNotes = countNotes(node);

  return (
    <div className="dir-tree-folder">
      {node.name && (
        <div
          className={`dir-tree-folder-label ${isExpanded ? 'expanded' : ''}`}
          style={{ paddingLeft: `${level * 16 + 8}px` }}
          onClick={() => onToggleFolder(node.path)}
        >
          <svg
            className="dir-tree-arrow"
            width="10"
            height="10"
            viewBox="0 0 10 10"
            style={{ transform: isExpanded ? 'rotate(90deg)' : 'rotate(0deg)' }}
          >
            <path d="M3 1l4 4-4 4" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" />
          </svg>
          <svg className="dir-tree-icon" width="14" height="14" viewBox="0 0 24 24" fill="none">
            {isExpanded ? (
              <path d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z" stroke="currentColor" strokeWidth="1.8" />
            ) : (
              <path d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z" fill="var(--primary-dim)" stroke="currentColor" strokeWidth="1.8" />
            )}
          </svg>
          <span className="dir-tree-name">{node.name}</span>
          <span className="dir-tree-count">{totalNotes}</span>
        </div>
      )}
      {(isExpanded || !node.name) && hasContent && (
        <div className="dir-tree-children">
          {node.children.map((child) => (
            <FolderNode
              key={child.path}
              node={child}
              level={node.name ? level + 1 : level}
              selectedPath={selectedPath}
              expandedPaths={expandedPaths}
              onToggleFolder={onToggleFolder}
              onSelectNote={onSelectNote}
              searchQuery={searchQuery}
            />
          ))}
          {node.notes.map((note) => {
            const isSelected = selectedPath === note.absPath;
            const isMatch = searchQuery && note.title.toLowerCase().includes(searchQuery.toLowerCase());
            return (
              <div
                key={note.absPath}
                className={`dir-tree-note ${isSelected ? 'selected' : ''} ${isMatch ? 'search-match' : ''}`}
                style={{ paddingLeft: `${(node.name ? level + 1 : level) * 16 + 8}px` }}
                onClick={() => onSelectNote(note)}
                title={note.relPathFromRoot}
              >
                <svg className="dir-tree-note-icon" width="12" height="12" viewBox="0 0 24 24" fill="none">
                  <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" stroke="currentColor" strokeWidth="1.8" />
                  <polyline points="14,2 14,8 20,8" stroke="currentColor" strokeWidth="1.8" fill="none" />
                </svg>
                <span className="dir-tree-note-name">{note.title}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function countNotes(node: TreeNode): number {
  let count = node.notes.length;
  for (const child of node.children) {
    count += countNotes(child);
  }
  return count;
}

function collectFolderPaths(node: TreeNode): string[] {
  const paths: string[] = [];
  if (node.path) paths.push(node.path);
  for (const child of node.children) {
    paths.push(...collectFolderPaths(child));
  }
  return paths;
}

export function NotesPage({ settings }: { settings: AppSettings }): JSX.Element {
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedNote, setSelectedNote] = useState<NoteItem | null>(null);
  const [previewContent, setPreviewContent] = useState<string>('');
  const [rawContent, setRawContent] = useState<string>('');
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [editContent, setEditContent] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState('');
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(new Set());

  const loadNotes = useCallback(async () => {
    if (!settings.aiToMd.notesRoot) {
      setError('未配置 Notes Root');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await window.workkb.listNotes(settings.aiToMd.notesRoot);
      if (res.ok && res.data) {
        const validNotes = res.data.filter((n) => !n.relPathFromRoot.startsWith('_rules/') && !n.relPathFromRoot.startsWith('_rules\\'));
        setNotes(validNotes);
        // 首次加载时展开所有文件夹
        const tree = buildTree(validNotes);
        const allPaths = collectFolderPaths(tree);
        setExpandedPaths(new Set(allPaths));
      } else {
        setError(res.error || '无法加载笔记列表');
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, [settings.aiToMd.notesRoot]);

  useEffect(() => {
    void loadNotes();
  }, [loadNotes]);

  useEffect(() => {
    if (!selectedNote) {
      setPreviewContent('');
      setRawContent('');
      setEditMode(false);
      return;
    }
    setLoadingPreview(true);
    setEditMode(false);
    window.workkb
      .readNoteContent(selectedNote.absPath)
      .then((res) => {
        if (res.ok && res.data) {
          setRawContent(res.data);
          // Remove frontmatter for preview
          let content = res.data;
          const match = content.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n([\s\S]*)$/);
          if (match) {
            content = match[1];
          }
          setPreviewContent(content.trim() || '(笔记内容为空)');
        } else {
          setPreviewContent(`读取失败: ${res.error}`);
          setRawContent('');
        }
      })
      .catch((err) => {
        setPreviewContent(`读取报错: ${String(err)}`);
        setRawContent('');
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

  function handleToggleFolder(path: string) {
    setExpandedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  }

  function handleStartEdit() {
    setEditContent(rawContent);
    setEditMode(true);
    setSaveMsg('');
  }

  async function handleSave() {
    if (!selectedNote) return;
    setSaving(true);
    setSaveMsg('');
    try {
      const res = await window.workkb.saveNoteContent(selectedNote.absPath, editContent);
      if (res.ok) {
        setRawContent(editContent);
        // 更新预览
        let content = editContent;
        const match = content.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n([\s\S]*)$/);
        if (match) content = match[1];
        setPreviewContent(content.trim() || '(笔记内容为空)');
        setSaveMsg('✅ 已保存');
        setTimeout(() => setSaveMsg(''), 3000);
        setEditMode(false);
        // 刷新笔记列表以更新 frontmatter 变化
        await loadNotes();
      } else {
        setSaveMsg(`❌ 保存失败: ${res.error}`);
      }
    } catch (err) {
      setSaveMsg(`❌ 保存出错: ${String(err)}`);
    } finally {
      setSaving(false);
    }
  }

  // 搜索过滤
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

  const tree = useMemo(() => buildTree(filteredNotes), [filteredNotes]);

  return (
    <div style={{ display: 'flex', height: '100%', overflow: 'hidden', background: 'var(--bg-0)' }}>
      {/* 目录树侧边栏 */}
      <div className="notes-sidebar">
        <div className="notes-sidebar-header">
          <h2 style={{ fontSize: '16px', fontWeight: 600, margin: '0 0 10px 0' }}>我的笔记</h2>
          <div style={{ display: 'flex', gap: '6px' }}>
            <input
              type="text"
              placeholder="搜索标题、标签..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="settings-input"
              style={{ flex: 1, fontSize: '12px', padding: '6px 10px' }}
            />
            <button
              className="settings-btn"
              onClick={() => void loadNotes()}
              style={{ padding: '0 8px', fontSize: '13px' }}
              title="刷新"
            >
              ↻
            </button>
          </div>
        </div>

        <div className="notes-sidebar-tree">
          {loading ? (
            <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-3)' }}>加载中...</div>
          ) : error ? (
            <div style={{ padding: '20px', color: 'var(--red)', fontSize: '13px' }}>{error}</div>
          ) : filteredNotes.length === 0 ? (
            <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-3)' }}>无记录</div>
          ) : (
            <FolderNode
              node={tree}
              level={0}
              selectedPath={selectedNote?.absPath ?? null}
              expandedPaths={expandedPaths}
              onToggleFolder={handleToggleFolder}
              onSelectNote={setSelectedNote}
              searchQuery={searchQuery}
            />
          )}
        </div>
      </div>

      {/* 笔记内容区域 */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: 'var(--bg-0)', overflow: 'hidden' }}>
        {selectedNote ? (
          <>
            {/* 标题栏 + 标签 */}
            <div className="note-detail-header">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <h1 style={{ margin: '0 0 8px 0', fontSize: '22px', color: 'var(--text-0)', flex: 1, lineHeight: 1.3 }}>
                  {selectedNote.title}
                </h1>
                <div style={{ display: 'flex', gap: '6px', flexShrink: 0, marginLeft: '12px' }}>
                  <button
                    className={`note-toolbar-btn ${editMode ? 'active' : ''}`}
                    onClick={() => editMode ? setEditMode(false) : handleStartEdit()}
                    title={editMode ? '取消编辑' : '编辑'}
                  >
                    {editMode ? (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    ) : (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7" />
                        <path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z" />
                      </svg>
                    )}
                    {editMode ? '预览' : '编辑'}
                  </button>
                  {editMode && (
                    <button className="note-toolbar-btn save" onClick={() => void handleSave()} disabled={saving}>
                      {saving ? '保存中...' : '💾 保存'}
                    </button>
                  )}
                  <button
                    className="note-toolbar-btn danger"
                    onClick={(e) => handleDelete(selectedNote, e)}
                    title="删除笔记"
                  >
                    🗑
                  </button>
                </div>
              </div>
              <div style={{ display: 'flex', gap: '12px', fontSize: '12px', color: 'var(--text-3)', marginBottom: '8px' }}>
                <span>📁 {selectedNote.relPathFromRoot}</span>
                {selectedNote.created && <span>🕒 {selectedNote.created}</span>}
              </div>
              {/* 标签显示 */}
              {selectedNote.tags && selectedNote.tags.length > 0 && (
                <div className="note-detail-tags">
                  {selectedNote.tags.map((t) => (
                    <span key={t} className="note-tag">#{t}</span>
                  ))}
                </div>
              )}
              {saveMsg && (
                <div style={{ fontSize: '12px', color: saveMsg.startsWith('✅') ? 'var(--green)' : 'var(--red)', marginTop: '4px' }}>
                  {saveMsg}
                </div>
              )}
            </div>
            {/* 内容区 */}
            <div className="note-detail-body">
              {loadingPreview ? (
                <div style={{ color: 'var(--text-3)' }}>读取中...</div>
              ) : editMode ? (
                <textarea
                  className="note-editor"
                  value={editContent}
                  onChange={(e) => setEditContent(e.target.value)}
                  spellCheck={false}
                />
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
