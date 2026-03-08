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
                <div className="settings-left">
                    {/* 快速指南 */}
                    <div className="settings-section" style={{ background: 'var(--primary-dim)', borderColor: 'var(--border-bright)' }}>
                        <div className="settings-section-title" style={{ color: 'var(--primary)' }}>📖 快速参数指南</div>
                        <div className="settings-label" style={{ fontSize: '12px', lineHeight: 1.6 }}>
                            <ol style={{ paddingLeft: '20px', margin: 0 }}>
                                <li>在右侧列表中选择或新建 <b>行为规则</b>。</li>
                                <li>规则顶部的 <code>YAML frontmatter</code> 负责控制各项目录：
                                    <ul style={{ paddingLeft: '16px', marginTop: '4px', color: 'var(--text-1)' }}>
                                        <li><b>notesRoot</b>: 生成的 .md 笔记的存储根目录</li>
                                        <li><b>destinationDir</b>: 拖拽文件的附件归档目录</li>
                                        <li><b>notesCategory</b>: 保存至根目录下的哪个分类子文件夹</li>
                                    </ul>
                                </li>
                                <li style={{ marginTop: '4px' }}>保存规则后，上述目录路径将自动生效。下方只需配置基本文件策略及 AI 引擎即可。</li>
                            </ol>
                        </div>
                    </div>

                    {/* 设定组：文件选项 */}
                    <div className="settings-section">
                        <div className="settings-section-title">文件处理策略</div>

                        <div className="settings-row">
                            <div className="settings-label">
                                <div>日期文件夹格式</div>
                                <div className="settings-sublabel">笔记归档时按日(YYYY-MM-DD)、按月或不分组</div>
                            </div>
                            <div className="settings-control">
                                <select className="settings-select" value={settings.dateFolderMode} onChange={(e) => update({ dateFolderMode: e.target.value as AppSettings['dateFolderMode'] })}>
                                    <option value="day">YYYY-MM-DD</option>
                                    <option value="month">YYYY-MM</option>
                                    <option value="none">None</option>
                                </select>
                            </div>
                        </div>

                        <div className="settings-row">
                            <div className="settings-label">
                                <div>保留原始文件名</div>
                                <div className="settings-sublabel">开启后附件保留原文件名，否则使用生成的标题重命名</div>
                            </div>
                            <div className="settings-control">
                                <label className="toggle-switch">
                                    <input type="checkbox" checked={settings.preserveFilename} onChange={(e) => update({ preserveFilename: e.target.checked })} />
                                    <div className="toggle-track"></div>
                                    <div className="toggle-thumb"></div>
                                </label>
                            </div>
                        </div>
                    </div>

                    {/* 设定组：AI 配置 */}
                    <div className="settings-section">
                        <div className="settings-section-title">AI 引擎配置</div>

                        <div className="settings-row">
                            <div className="settings-label">
                                <div>启用 AI 解析</div>
                                <div className="settings-sublabel">关闭后仅执行文件归档，不调用 AI 处理内容</div>
                            </div>
                            <div className="settings-control">
                                <label className="toggle-switch">
                                    <input type="checkbox" checked={ai.enabled} onChange={(e) => updateAi({ enabled: e.target.checked })} />
                                    <div className="toggle-track"></div>
                                    <div className="toggle-thumb"></div>
                                </label>
                            </div>
                        </div>

                        <div className="settings-row two-col" style={{ alignItems: 'flex-start' }}>
                            <div className="settings-label">
                                <div>Base URL & 模型</div>
                                <div className="settings-sublabel">OpenAI 兼容端点 API 地址和请求所需的模型名称</div>
                            </div>
                            <div className="settings-control" style={{ flexDirection: 'column' }}>
                                <input className="settings-input" type="text" value={openai.baseUrl} placeholder="URL" onChange={(e) => updateOpenAi({ baseUrl: e.target.value })} />
                                <input className="settings-input" type="text" value={openai.model} placeholder="Model" onChange={(e) => updateOpenAi({ model: e.target.value })} />
                            </div>
                        </div>

                        <div className="settings-row">
                            <div className="settings-label">
                                <div>API 密钥</div>
                                <div className="settings-sublabel">用于请求 AI 服务的 API Key，本地加密存储</div>
                            </div>
                            <div className="settings-control">
                                <input className="settings-input" type="password" value={openai.apiKey} placeholder="sk-••••••••••••••••" onChange={(e) => updateOpenAi({ apiKey: e.target.value })} />
                            </div>
                        </div>

                        <div className="settings-row">
                            <div className="settings-label">
                                <div>接口端点模式</div>
                                <div className="settings-sublabel">Auto: 自动探测；或手动选择 Responses / Chat 端点</div>
                            </div>
                            <div className="settings-control">
                                <select className="settings-select" value={openai.endpointMode} onChange={(e) => updateOpenAi({ endpointMode: e.target.value as any })}>
                                    <option value="auto">Auto</option>
                                    <option value="responses">Responses API</option>
                                    <option value="chat_completions">Chat Completions</option>
                                </select>
                            </div>
                        </div>

                        <div className="settings-row two-col">
                            <div className="settings-label">
                                <div>参数限制</div>
                                <div className="settings-sublabel">左: 温度(越高越发散) 右: 达到最大字符截断处理</div>
                            </div>
                            <div className="settings-control">
                                <input className="settings-input" type="number" step="0.1" min="0" max="2" value={openai.temperature} placeholder="Temp" onChange={(e) => updateOpenAi({ temperature: Number(e.target.value) })} />
                                <input className="settings-input" type="number" value={ai.maxCharsForAi} placeholder="Max" onChange={(e) => updateAi({ maxCharsForAi: Number(e.target.value) })} />
                            </div>
                        </div>
                    </div>
                </div>

                {/* 右侧：规则区 */}
                <div className="settings-right">
                    <div className="settings-section rule-panel">
                        <div className="settings-section-title">AI 行为规则编辑器</div>

                        {!ai.notesRoot ? (
                            <div style={{ textAlign: 'center', padding: '24px 16px' }}>
                                <div style={{ fontSize: '13px', color: 'var(--text-1)', marginBottom: '12px', lineHeight: 1.6 }}>
                                    首次使用需要先选择<b>知识库根目录</b>
                                    <div style={{ fontSize: '11px', color: 'var(--text-3)', marginTop: '4px' }}>
                                        选择后会自动创建 _rules 目录并加载默认规则模板
                                    </div>
                                </div>
                                <button
                                    className="action-btn"
                                    style={{ width: 'auto', padding: '8px 20px', fontSize: '13px' }}
                                    onClick={async () => {
                                        const picked = await window.workkb.pickDestination();
                                        if (picked.ok && picked.data) {
                                            updateAi({ notesRoot: picked.data });
                                            await window.workkb.initSampleRules(picked.data);
                                        }
                                    }}
                                >
                                    📂 选择知识库目录
                                </button>
                            </div>
                        ) : (
                            <>
                                <div className="rule-toolbar">
                                    <select
                                        value={ai.ruleFile}
                                        onChange={(e) => updateAi({ ruleFile: e.target.value })}
                                        className="settings-select rule-select"
                                    >
                                        <option value="">（未选择规则文件）</option>
                                        {ruleFiles.map((f) => (
                                            <option key={f} value={f}>{f}</option>
                                        ))}
                                    </select>
                                    <button className="rule-icon-btn" onClick={() => void onRefreshRuleFiles()} title="刷新">↻</button>
                                    <button className="rule-icon-btn" onClick={() => { setIsCreating(true); setCreateValue(''); }} title="新建">＋</button>
                                    {ai.ruleFile && (
                                        <button className="rule-icon-btn" onClick={() => { setIsRenaming(true); setRenameValue(ai.ruleFile.replace(/\.md$/i, '')); }} title="重命名">✎</button>
                                    )}
                                    {ai.ruleFile && (
                                        <button className="rule-icon-btn action-btn text-button" style={{ width: 'auto', padding: '0 8px', fontSize: '11px' }} onClick={() => setPreviewMode(!previewMode)} title="切换编辑/预览">
                                            {previewMode ? '编辑' : '预览'}
                                        </button>
                                    )}
                                </div>

                                {isCreating && (
                                    <div className="rule-rename-bar">
                                        <input
                                            className="settings-input rule-rename-input"
                                            type="text"
                                            value={createValue}
                                            onChange={(e) => setCreateValue(e.target.value)}
                                            onKeyDown={(e) => { if (e.key === 'Enter') void onCreateConfirm(); if (e.key === 'Escape') setIsCreating(false); }}
                                            placeholder="输入新文件名"
                                            autoFocus
                                        />
                                        <button className="browse-btn" onClick={() => void onCreateConfirm()}>创建</button>
                                        <button className="browse-btn" onClick={() => setIsCreating(false)}>取消</button>
                                    </div>
                                )}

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
                                        <button className="browse-btn" onClick={() => void onRenameConfirm()}>确认</button>
                                        <button className="browse-btn" onClick={() => setIsRenaming(false)}>取消</button>
                                    </div>
                                )}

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
                                            <div className="rule-editor-status">
                                                {ruleMsg && <span className={ruleMsg.startsWith('已') ? 'rule-ok' : 'rule-err'}>{ruleMsg}</span>}
                                                {!ruleMsg && ruleDirty && <span className="rule-dirty">● 未保存</span>}
                                                {!ruleMsg && !ruleDirty && <span style={{ color: 'var(--text-3)' }}>已同步</span>}
                                            </div>
                                            <button
                                                className="action-btn rule-save-btn"
                                                style={{ height: '28px', fontSize: '12px' }}
                                                disabled={!ruleDirty || ruleSaving}
                                                onClick={() => void onSaveRule()}
                                            >
                                                {ruleSaving ? '保存中...' : '保存更改'}
                                            </button>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="rule-empty-hint" style={{ marginTop: '10px' }}>请在上方选择文件来编辑</div>
                                )}
                            </>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
