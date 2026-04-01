import { useState } from 'react';

export interface EditConfirmPanelProps {
  metadata: any;
  onConfirm: (editedMetadata: any) => void;
  onCancel: () => void;
  onSkip: () => void;
  targetFolder: string;
}

export function EditConfirmPanel({ metadata, onConfirm, onCancel, onSkip, targetFolder }: EditConfirmPanelProps): JSX.Element {
  const [edited, setEdited] = useState({ ...metadata });
  const [newTag, setNewTag] = useState('');

  const handleAddTag = () => {
    const t = newTag.trim().toLowerCase();
    if (t && !edited.tags.includes(t)) {
      setEdited({ ...edited, tags: [...edited.tags, t] });
    }
    setNewTag('');
  };

  const handleRemoveTag = (tag: string) => {
    setEdited({ ...edited, tags: edited.tags.filter((t: string) => t !== tag) });
  };

  const handleRemoveLink = (link: string) => {
    setEdited({ ...edited, suggested_links: edited.suggested_links.filter((l: string) => l !== link) });
  };

  // Convert fixed_fields to array for editing (if needed), or just let them edit subfolder
  const subfolder = edited.fixed_fields?.subfolder || '';

  return (
    <div className="preview-modal-overlay" onClick={onCancel}>
      <div className="preview-modal-content edit-confirm-panel" onClick={(e) => e.stopPropagation()} style={{ width: '100%', height: '100%', maxWidth: '100%', maxHeight: '100%', borderRadius: 0, border: 'none' }}>
        <div className="preview-modal-header">
          <h3>编辑并确认生成</h3>
          <button className="preview-modal-close" onClick={onCancel}>✕</button>
        </div>
        <div className="preview-modal-body" style={{ flex: 1, padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px', overflowY: 'auto' }}>
          
          <div className="settings-row" style={{ padding: 0 }}>
            <div className="settings-label" style={{ width: '80px', flexShrink: 0 }}>标题</div>
            <input
              type="text"
              className="settings-input"
              value={edited.title}
              onChange={(e) => setEdited({ ...edited, title: e.target.value })}
              style={{ flex: 1 }}
            />
          </div>

          <div className="settings-row" style={{ padding: 0, alignItems: 'stretch', flex: 1, minHeight: 0 }}>
            <div className="settings-label" style={{ width: '80px', flexShrink: 0, marginTop: '8px' }}>摘要</div>
            <textarea
              className="textarea"
              style={{ flex: 1, border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: '12px', resize: 'none', fontFamily: 'inherit', lineHeight: 1.6 }}
              value={edited.summary}
              onChange={(e) => setEdited({ ...edited, summary: e.target.value })}
            />
          </div>

          <div className="settings-row" style={{ padding: 0, alignItems: 'center' }}>
            <div className="settings-label" style={{ width: '80px', flexShrink: 0 }}>标签</div>
            <div className="custom-scrollbar" style={{ flex: 1, display: 'flex', flexWrap: 'nowrap', gap: '8px', alignItems: 'center', overflowX: 'auto', paddingBottom: '4px' }}>
              {edited.tags.map((tag: string) => (
                <span key={tag} style={{ flexShrink: 0, background: 'var(--primary-dim)', color: 'var(--primary)', padding: '4px 10px', borderRadius: '16px', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                  #{tag}
                  <button onClick={() => handleRemoveTag(tag)} style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: '14px', lineHeight: 1 }}>×</button>
                </span>
              ))}
              <input
                type="text"
                className="settings-input"
                style={{ width: '100px', padding: '4px 8px', fontSize: '12px', flexShrink: 0 }}
                placeholder="+ 新标签"
                value={newTag}
                onChange={(e) => setNewTag(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleAddTag()}
                onBlur={handleAddTag}
              />
            </div>
          </div>

          <div className="settings-row" style={{ padding: 0 }}>
            <div className="settings-label" style={{ width: '80px', flexShrink: 0 }}>保存子目录</div>
            <input
              type="text"
              className="settings-input"
              placeholder="例如: GC (留空则保存在当前分类根目录)"
              value={subfolder}
              onChange={(e) => setEdited({ ...edited, fixed_fields: { ...edited.fixed_fields, subfolder: e.target.value } })}
              style={{ flex: 1 }}
            />
          </div>
          
          <div style={{ fontSize: '12px', color: 'var(--text-3)', paddingLeft: '80px', marginTop: '-10px' }}>
            实际保存路径: <span style={{ fontFamily: 'var(--font-mono)' }}>{targetFolder}{subfolder ? `/${subfolder}` : ''}/{edited.title || 'Untitled'}.md</span>
          </div>

          {edited.suggested_links?.length > 0 && (
            <div className="settings-row" style={{ padding: 0, alignItems: 'center' }}>
              <div className="settings-label" style={{ width: '80px', flexShrink: 0 }}>关联笔记</div>
              <div className="custom-scrollbar" style={{ flex: 1, display: 'flex', flexWrap: 'nowrap', gap: '8px', overflowX: 'auto', paddingBottom: '4px' }}>
                {edited.suggested_links.map((link: string) => (
                  <span key={link} style={{ flexShrink: 0, background: 'var(--bg-2)', color: 'var(--text-1)', padding: '4px 10px', borderRadius: '16px', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    [[{link}]]
                    <button onClick={() => handleRemoveLink(link)} style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: '14px', lineHeight: 1 }}>×</button>
                  </span>
                ))}
              </div>
            </div>
          )}
          
        </div>
        <div style={{ padding: '16px 20px', borderTop: '1px solid var(--border-card)', background: 'var(--bg-0)', display: 'flex', justifyContent: 'flex-end', gap: '12px', borderBottomLeftRadius: 'var(--radius)', borderBottomRightRadius: 'var(--radius)' }}>
          <button className="settings-btn" onClick={onSkip} style={{ marginRight: 'auto', background: 'transparent', border: '1px solid var(--border)', color: 'var(--text-2)' }}>
            跳过并直接生成
          </button>
          <button className="settings-btn secondary" onClick={onCancel}>
            取消
          </button>
          <button className="settings-btn primary" onClick={() => onConfirm(edited)}>
            确认生成
          </button>
        </div>
      </div>
    </div>
  );
}
