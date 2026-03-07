import { useEffect, useState } from 'react';
import { marked } from 'marked';
import type { AppSettings } from '../../../main/types';

interface Props {
    settings: AppSettings;
    onBack: () => void;
    onUpdateSettings: (s: AppSettings) => Promise<void>;
    isActive: boolean;
}

export function SettingsPage({ settings, onBack, onUpdateSettings, isActive }: Props): JSX.Element {
    const ai = settings.aiToMd;
    const openai = ai.openai;

    // Rule 编辑器状态
    const [ruleFiles, setRuleFiles] = useState<string[]>([]);
    const [ruleContent, setRuleContent] = useState('');
    const [ruleDirty, setRuleDirty] = useState(false);
    const [ruleSaving, setRuleSaving] = useState(false);
    const [ruleMsg, setRuleMsg] = useState('');
    // 重命名状态
    const [isRenaming, setIsRenaming] = useState(false);
    const [renameValue, setRenameValue] = useState('');
    // 新建状态
    const [isCreating, setIsCreating] = useState(false);
    const [createValue, setCreateValue] = useState('');
    // 预览模式
    const [previewMode, setPreviewMode] = useState(false);

    function update(patch: Partial<AppSettings>): void {
        void onUpdateSettings({ ...settings, ...patch });
    }

    function updateAi(patch: Partial<typeof ai>): void {
        void onUpdateSettings({ ...settings, aiToMd: { ...ai, ...patch } });
    }

    function updateOpenAi(patch: Partial<typeof openai>): void {
        void onUpdateSettings({ ...settings, aiToMd: { ...ai, openai: { ...openai, ...patch } } });
    }

    async function onBrowseDestination(): Promise<void> {
        const picked = await window.workkb.pickDestination();
        if (picked.ok && picked.data) update({ destinationDir: picked.data });
    }

    async function onBrowseNotesRoot(): Promise<void> {
        const picked = await window.workkb.pickDestination();
        if (picked.ok && picked.data) updateAi({ notesRoot: picked.data });
    }

    // 加载 .md 文件列表
    useEffect(() => {
        if (!ai.notesRoot || !window.workkb) { setRuleFiles([]); return; }
        void (async () => {
            const res = await window.workkb.listRuleFiles(ai.notesRoot);
            if (res.ok && res.data) setRuleFiles(res.data);
        })();
    }, [ai.notesRoot]);

    // 加载选中文件的内容
    useEffect(() => {
        if (!ai.notesRoot || !ai.ruleFile || !window.workkb) {
            setRuleContent(''); setRuleDirty(false); return;
        }
        void (async () => {
            const res = await window.workkb.readRule(ai.notesRoot, ai.ruleFile);
            if (res.ok && res.data) {
                const text = res.data;
                const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
                if (match) {
                    const frontmatter = match[1];
                    const newNotesRoot = (frontmatter.match(/notesRoot:\s*"(.*?)"/)?.[1] || frontmatter.match(/notesRoot:\s*([^"\r\n]+)/)?.[1] || '').trim();
                    const newDestDir = (frontmatter.match(/destinationDir:\s*"(.*?)"/)?.[1] || frontmatter.match(/destinationDir:\s*([^"\r\n]+)/)?.[1] || '').trim();
                    const newNotesCategory = (frontmatter.match(/notesCategory:\s*"(.*?)"/)?.[1] || frontmatter.match(/notesCategory:\s*([^"\r\n]+)/)?.[1] || '').trim();

                    if (newDestDir && newDestDir !== settings.destinationDir) {
                        update({ destinationDir: newDestDir });
                    }
                    if ((newNotesRoot && newNotesRoot !== ai.notesRoot) || (newNotesCategory && newNotesCategory !== ai.notesCategory)) {
                        updateAi({
                            ...(newNotesRoot && newNotesRoot !== ai.notesRoot ? { notesRoot: newNotesRoot } : {}),
                            ...(newNotesCategory && newNotesCategory !== ai.notesCategory ? { notesCategory: newNotesCategory } : {})
                        });
                    }
                }
                setRuleContent(text); // 不再丢弃 frontmatter，直接使用完整内容展示
            } else {
                setRuleContent('');
            }
            setRuleDirty(false);
            setRuleMsg('');
        })();
    }, [ai.ruleFile]); // 仅依赖 ruleFile，避免由于更改 notesRoot 而导致无限循环

    async function onSaveRule(): Promise<void> {
        if (!ai.notesRoot || !ai.ruleFile) return;
        setRuleSaving(true); setRuleMsg('');

        let contentToSave = ruleContent;
        const fmMatch = contentToSave.match(/^---\r?\n([\s\S]*?)\r?\n---/);
        if (fmMatch) {
            let fm = fmMatch[1];
            fm = fm.replace(/notesRoot:\s*".*?"/, `notesRoot: "${ai.notesRoot.replace(/\\/g, '\\\\')}"`);
            fm = fm.replace(/destinationDir:\s*".*?"/, `destinationDir: "${settings.destinationDir.replace(/\\/g, '\\\\')}"`);
            fm = fm.replace(/notesCategory:\s*".*?"/, `notesCategory: "${ai.notesCategory}"`);
            contentToSave = contentToSave.replace(/^---\r?\n[\s\S]*?\r?\n---/, `---\n${fm}\n---`);
        }

        const res = await window.workkb.saveRule(ai.notesRoot, ai.ruleFile, contentToSave);
        setRuleSaving(false);
        if (res.ok) {
            setRuleDirty(false);
            setRuleContent(contentToSave);
            setRuleMsg('已保存');
            setTimeout(() => setRuleMsg(''), 2000);
        } else {
            setRuleMsg(`保存失败: ${res.error}`);
        }
    }

    async function onRefreshRuleFiles(): Promise<void> {
        if (!ai.notesRoot) return;
        const res = await window.workkb.listRuleFiles(ai.notesRoot);
        if (res.ok && res.data) setRuleFiles(res.data);
    }

    // 重命名：先保存旧文件内容到新文件名，再删除旧文件（通过保存空内容然后覆盖）
    // 简化实现：保存为新文件名，然后切换到新文件
    async function onRenameConfirm(): Promise<void> {
        if (!ai.notesRoot || !ai.ruleFile || !renameValue.trim()) return;
        const newName = renameValue.trim().endsWith('.md') ? renameValue.trim() : `${renameValue.trim()}.md`;
        if (newName === ai.ruleFile) { setIsRenaming(false); return; }
        // 保存内容到新文件
        const res = await window.workkb.saveRule(ai.notesRoot, newName, ruleContent);
        if (res.ok) {
            // 清空旧文件内容（标记为空）
            await window.workkb.saveRule(ai.notesRoot, ai.ruleFile, '');
            updateAi({ ruleFile: newName });
            setIsRenaming(false);
            await onRefreshRuleFiles();
            setRuleMsg('已重命名');
            setTimeout(() => setRuleMsg(''), 2000);
        }
    }

    async function onCreateConfirm(): Promise<void> {
        if (!ai.notesRoot || !createValue.trim()) return;
        setRuleSaving(true);
        setRuleMsg('正在利用 AI 生成规则模板...');

        const newName = createValue.trim().endsWith('.md') ? createValue.trim() : `${createValue.trim()}.md`;

        const generateRes = await window.workkb.generateRule(createValue.trim(), settings);

        if (!generateRes.ok || !generateRes.data) {
            setRuleMsg(`生成失败: ${generateRes.error}`);
            setRuleSaving(false);
            return;
        }

        const generatedContent = generateRes.data;
        const res = await window.workkb.saveRule(ai.notesRoot, newName, generatedContent);

        if (res.ok) {
            updateAi({ ruleFile: newName });
            setIsCreating(false);
            setCreateValue('');
            await onRefreshRuleFiles();
            setRuleMsg('已创建新规则');
            setTimeout(() => setRuleMsg(''), 2000);
        } else {
            setRuleMsg(`保存模板失败: ${res.error}`);
        }
        setRuleSaving(false);
    }

    return (
        <div className={`settings-page ${isActive ? 'active' : ''}`}>
            <div className="settings-two-col">

                {/* ═══ 左栏：设置 ═══ */}
                <div className="settings-left">

                    {/* 工作目录 */}
                    <div className="settings-section">
                        <div className="settings-section-title">目录路径配置</div>

                        <div className="settings-row">
                            <div className="settings-label">
                                知识库根目录
                                <div className="settings-sublabel">Notes Root</div>
                            </div>
                            <div className="settings-control">
                                <input className="settings-input" type="text" readOnly value={ai.notesRoot} placeholder="点击右侧选择" />
                                <button className="browse-btn" onClick={() => void onBrowseNotesRoot()}>浏览</button>
                            </div>
                        </div>

                        <div className="settings-row">
                            <div className="settings-label">
                                归档目录
                                <div className="settings-sublabel">Destination Dir</div>
                            </div>
                            <div className="settings-control">
                                <input className="settings-input" type="text" readOnly value={settings.destinationDir} placeholder="选择存放原文件目录 (可选)" />
                                <button className="browse-btn" onClick={() => void onBrowseDestination()}>浏览</button>
                            </div>
                        </div>

                        <div className="settings-row">
                            <div className="settings-label">
                                笔记分类子目录
                                <div className="settings-sublabel">Category</div>
                            </div>
                            <div className="settings-control">
                                <input
                                    className="settings-input" type="text"
                                    value={ai.notesCategory} placeholder="例如: Inbox"
                                    onChange={(e) => updateAi({ notesCategory: e.target.value })}
                                />
                            </div>
                        </div>
                    </div>

                    {/* 文件选项 */}
                    <div className="settings-section">
                        <div className="settings-section-title">文件处理策略</div>

                        <div className="settings-row">
                            <div className="settings-label">
                                日期文件夹格式
                                <div className="settings-sublabel">Date Folder</div>
                            </div>
                            <div className="settings-control">
                                <select className="settings-select" value={settings.dateFolderMode}
                                    onChange={(e) => update({ dateFolderMode: e.target.value as AppSettings['dateFolderMode'] })}>
                                    <option value="day">YYYY-MM-DD</option>
                                    <option value="month">YYYY-MM</option>
                                    <option value="none">None</option>
                                </select>
                            </div>
                        </div>

                        <div className="settings-row">
                            <div className="settings-label">
                                保留原始文件名
                                <div className="settings-sublabel">Keep Original Filename</div>
                            </div>
                            <div className="settings-control" style={{ justifyContent: 'flex-end' }}>
                                <label className="toggle-switch">
                                    <input type="checkbox" checked={settings.preserveFilename}
                                        onChange={(e) => update({ preserveFilename: e.target.checked })} />
                                    <div className="toggle-track"></div>
                                    <div className="toggle-thumb"></div>
                                </label>
                            </div>
                        </div>
                    </div>

                    {/* AI 配置 */}
                    <div className="settings-section">
                        <div className="settings-section-title">AI 引擎配置</div>

                        <div className="settings-row">
                            <div className="settings-label">
                                启用 AI 解析
                                <div className="settings-sublabel">AI Engine</div>
                            </div>
                            <div className="settings-control" style={{ justifyContent: 'flex-end' }}>
                                <label className="toggle-switch">
                                    <input type="checkbox" checked={ai.enabled}
                                        onChange={(e) => updateAi({ enabled: e.target.checked })} />
                                    <div className="toggle-track"></div>
                                    <div className="toggle-thumb"></div>
                                </label>
                            </div>
                        </div>

                        <div className="settings-row two-col">
                            <div className="settings-label">
                                Base URL & 模型
                                <div className="settings-sublabel">Model Config</div>
                            </div>
                            <div className="settings-control">
                                <input className="settings-input" type="text" value={openai.baseUrl}
                                    placeholder="https://api.openai.com/v1"
                                    onChange={(e) => updateOpenAi({ baseUrl: e.target.value })} />
                                <input className="settings-input" type="text" value={openai.model}
                                    placeholder="gpt-4o"
                                    onChange={(e) => updateOpenAi({ model: e.target.value })} />
                            </div>
                        </div>

                        <div className="settings-row">
                            <div className="settings-label">
                                API 密钥
                                <div className="settings-sublabel">API Key</div>
                            </div>
                            <div className="settings-control">
                                <input className="settings-input" type="password" value={openai.apiKey}
                                    placeholder="sk-••••••••••••••••"
                                    onChange={(e) => updateOpenAi({ apiKey: e.target.value })} />
                            </div>
                        </div>

                        <div className="settings-row">
                            <div className="settings-label">
                                接口端点模式
                                <div className="settings-sublabel">Endpoint Mode</div>
                            </div>
                            <div className="settings-control">
                                <select className="settings-select" value={openai.endpointMode}
                                    onChange={(e) => updateOpenAi({ endpointMode: e.target.value as any })}>
                                    <option value="auto">Auto</option>
                                    <option value="responses">Responses API</option>
                                    <option value="chat_completions">Chat Completions</option>
                                </select>
                            </div>
                        </div>

                        <div className="settings-row two-col">
                            <div className="settings-label">
                                Temperature / Max Chars
                                <div className="settings-sublabel">Generation Params</div>
                            </div>
                            <div className="settings-control">
                                <input className="settings-input" type="number" step="0.1" min="0" max="2"
                                    value={openai.temperature} placeholder="Temp"
                                    onChange={(e) => updateOpenAi({ temperature: Number(e.target.value) })} />
                                <input className="settings-input" type="number"
                                    value={ai.maxCharsForAi} placeholder="Max Chars"
                                    onChange={(e) => updateAi({ maxCharsForAi: Number(e.target.value) })} />
                            </div>
                        </div>
                    </div>
                </div>

                {/* ═══ 右栏：规则编辑器 ═══ */}
                <div className="settings-right">
                    <div className="settings-section rule-panel">
                        <div className="settings-section-title">AI 行为规则</div>

                        {!ai.notesRoot ? (
                            <div className="rule-empty-hint">
                                请先在左侧配置「知识库根目录」
                            </div>
                        ) : (
                            <>
                                {/* 文件选择行 */}
                                <div className="rule-toolbar">
                                    <select
                                        className="settings-select rule-select"
                                        value={ai.ruleFile}
                                        onChange={(e) => updateAi({ ruleFile: e.target.value })}
                                    >
                                        <option value="">（未选择）</option>
                                        {ruleFiles.map((f) => (
                                            <option key={f} value={f}>{f}</option>
                                        ))}
                                    </select>
                                    <button className="rule-icon-btn" onClick={() => void onRefreshRuleFiles()} title="刷新文件列表">
                                        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                                            <path d="M10.5 6a4.5 4.5 0 11-1.2-3.06" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                                            <path d="M10.5 1.5v2h-2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
                                        </svg>
                                    </button>
                                    <button
                                        className="rule-icon-btn"
                                        onClick={() => { setIsCreating(true); setCreateValue(''); }}
                                        title="新建规则"
                                    >
                                        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                                            <path d="M6 2v8M2 6h8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                                        </svg>
                                    </button>
                                    {ai.ruleFile && (
                                        <>
                                            <button
                                                className="rule-icon-btn"
                                                onClick={() => { setIsRenaming(true); setRenameValue(ai.ruleFile.replace(/\.md$/i, '')); }}
                                                title="重命名"
                                            >
                                                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                                                    <path d="M8.5 1.5l2 2-7 7H1.5V8.5l7-7z" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
                                                </svg>
                                            </button>
                                            <button
                                                className="rule-icon-btn"
                                                style={{ marginLeft: 'auto', width: 'auto', padding: '0 8px', fontSize: '12px' }}
                                                onClick={() => setPreviewMode(!previewMode)}
                                                title="切换编辑/预览"
                                            >
                                                {previewMode ? '✏️ 编辑' : '👁 预览'}
                                            </button>
                                        </>
                                    )}
                                </div>

                                {/* 新建浮层 */}
                                {isCreating && (
                                    <div className="rule-rename-bar">
                                        <input
                                            className="settings-input rule-rename-input"
                                            type="text"
                                            value={createValue}
                                            onChange={(e) => setCreateValue(e.target.value)}
                                            onKeyDown={(e) => { if (e.key === 'Enter') void onCreateConfirm(); if (e.key === 'Escape') setIsCreating(false); }}
                                            placeholder="输入新规则文件名"
                                            autoFocus
                                        />
                                        <span className="rule-rename-ext">.md</span>
                                        <button className="browse-btn" onClick={() => void onCreateConfirm()}>创建</button>
                                        <button className="browse-btn" onClick={() => setIsCreating(false)}>取消</button>
                                    </div>
                                )}

                                {/* 重命名浮层 */}
                                {isRenaming && (
                                    <div className="rule-rename-bar">
                                        <input
                                            className="settings-input rule-rename-input"
                                            type="text"
                                            value={renameValue}
                                            onChange={(e) => setRenameValue(e.target.value)}
                                            onKeyDown={(e) => { if (e.key === 'Enter') void onRenameConfirm(); if (e.key === 'Escape') setIsRenaming(false); }}
                                            placeholder="输入新文件名"
                                            autoFocus
                                        />
                                        <span className="rule-rename-ext">.md</span>
                                        <button className="browse-btn" onClick={() => void onRenameConfirm()}>确认</button>
                                        <button className="browse-btn" onClick={() => setIsRenaming(false)}>取消</button>
                                    </div>
                                )}

                                {/* 编辑器 */}
                                {ai.ruleFile ? (
                                    <div className="rule-editor-wrap">
                                        {previewMode ? (
                                            <div
                                                className="rule-editor rule-preview"
                                                dangerouslySetInnerHTML={{ __html: marked.parse(ruleContent) as string }}
                                            />
                                        ) : (
                                            <textarea
                                                className="rule-editor"
                                                value={ruleContent}
                                                onChange={(e) => { setRuleContent(e.target.value); setRuleDirty(true); }}
                                                placeholder="在此编辑 AI 行为规则内容..."
                                                spellCheck={false}
                                            />
                                        )}
                                        <div className="rule-editor-footer">
                                            <span className="rule-editor-status">
                                                {ruleMsg && <span className={ruleMsg.startsWith('已') ? 'rule-ok' : 'rule-err'}>{ruleMsg}</span>}
                                                {!ruleMsg && ruleDirty && <span className="rule-dirty">● 未保存</span>}
                                                {!ruleMsg && !ruleDirty && ai.ruleFile && <span style={{ color: 'var(--text-3)' }}>已同步</span>}
                                            </span>
                                            <button
                                                className="browse-btn rule-save-btn"
                                                disabled={!ruleDirty || ruleSaving}
                                                onClick={() => void onSaveRule()}
                                            >
                                                {ruleSaving ? '保存中...' : '💾 保存'}
                                            </button>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="rule-empty-hint">
                                        从上方下拉菜单中选择一个 .md 文件
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                </div>

            </div>
        </div>
    );
}
