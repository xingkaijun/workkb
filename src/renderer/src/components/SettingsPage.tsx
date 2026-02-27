import type { AppSettings } from '../../../main/types';

interface Props {
    settings: AppSettings;
    onBack: () => void;
    onUpdateSettings: (s: AppSettings) => Promise<void>;
}

export function SettingsPage({ settings, onBack, onUpdateSettings }: Props): JSX.Element {
    const ai = settings.aiToMd;
    const openai = ai.openai;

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

    return (
        <div className="settings-page animate-in">
            <button className="settings-back" onClick={onBack}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="15 18 9 12 15 6" />
                </svg>
                返回
            </button>

            {/* 工作目录 */}
            <div className="settings-section">
                <div className="settings-section-title">工作目录</div>
                <div className="field-group">
                    <div className="field">
                        <span className="field-label">知识库根目录（Notes Root）</span>
                        <div className="field-browse">
                            <input type="text" readOnly value={ai.notesRoot} placeholder="选择你的 Obsidian Vault 或知识库目录" />
                            <button className="btn-secondary" onClick={() => void onBrowseNotesRoot()}>浏览</button>
                        </div>
                    </div>
                    <div className="field">
                        <span className="field-label">笔记分类子目录</span>
                        <input
                            type="text"
                            value={ai.notesCategory}
                            placeholder="例如 WorkKB/Inbox"
                            onChange={(e) => updateAi({ notesCategory: e.target.value })}
                        />
                    </div>
                    <div className="field">
                        <span className="field-label">附件归档目录</span>
                        <div className="field-browse">
                            <input type="text" readOnly value={settings.destinationDir} placeholder="附件复制到此目录（可选）" />
                            <button className="btn-secondary" onClick={() => void onBrowseDestination()}>浏览</button>
                        </div>
                    </div>
                </div>
            </div>

            {/* 文件选项 */}
            <div className="settings-section">
                <div className="settings-section-title">文件选项</div>
                <div className="field-group">
                    <div className="field-row">
                        <div className="field">
                            <span className="field-label">日期文件夹</span>
                            <select
                                value={settings.dateFolderMode}
                                onChange={(e) => update({ dateFolderMode: e.target.value as AppSettings['dateFolderMode'] })}
                            >
                                <option value="day">YYYY-MM-DD</option>
                                <option value="month">YYYY-MM</option>
                                <option value="none">无</option>
                            </select>
                        </div>
                        <div className="field">
                            <span className="field-label">保留原始文件名</span>
                            <div className="toggle-row">
                                <span>{settings.preserveFilename ? '已启用' : '已禁用'}</span>
                                <label className="toggle">
                                    <input
                                        type="checkbox"
                                        checked={settings.preserveFilename}
                                        onChange={(e) => update({ preserveFilename: e.target.checked })}
                                    />
                                    <span className="toggle-slider" />
                                </label>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* AI 配置 */}
            <div className="settings-section">
                <div className="settings-section-title">AI 配置</div>
                <div className="field-group">
                    <div className="toggle-row">
                        <span>启用 AI 笔记生成</span>
                        <label className="toggle">
                            <input
                                type="checkbox"
                                checked={ai.enabled}
                                onChange={(e) => updateAi({ enabled: e.target.checked })}
                            />
                            <span className="toggle-slider" />
                        </label>
                    </div>

                    <div className="field-row">
                        <div className="field">
                            <span className="field-label">OpenAI Base URL</span>
                            <input
                                type="text"
                                value={openai.baseUrl}
                                placeholder="https://api.openai.com/v1"
                                onChange={(e) => updateOpenAi({ baseUrl: e.target.value })}
                            />
                        </div>
                        <div className="field">
                            <span className="field-label">Model</span>
                            <input
                                type="text"
                                value={openai.model}
                                placeholder="gpt-4o"
                                onChange={(e) => updateOpenAi({ model: e.target.value })}
                            />
                        </div>
                    </div>

                    <div className="field">
                        <span className="field-label">API Key</span>
                        <input
                            type="password"
                            value={openai.apiKey}
                            placeholder="sk-... (本地存储，不会上传)"
                            onChange={(e) => updateOpenAi({ apiKey: e.target.value })}
                        />
                    </div>

                    <div className="field-row">
                        <div className="field">
                            <span className="field-label">Endpoint 模式</span>
                            <select
                                value={openai.endpointMode}
                                onChange={(e) => updateOpenAi({ endpointMode: e.target.value as any })}
                            >
                                <option value="auto">Auto（自动检测）</option>
                                <option value="responses">Responses API</option>
                                <option value="chat_completions">Chat Completions API</option>
                            </select>
                        </div>
                        <div className="field">
                            <span className="field-label">Temperature</span>
                            <input
                                type="number"
                                step="0.1"
                                min="0"
                                max="2"
                                value={openai.temperature}
                                onChange={(e) => updateOpenAi({ temperature: Number(e.target.value) })}
                            />
                        </div>
                    </div>

                    <div className="field">
                        <span className="field-label">最大输入字符数</span>
                        <input
                            type="number"
                            value={ai.maxCharsForAi}
                            onChange={(e) => updateAi({ maxCharsForAi: Number(e.target.value) })}
                        />
                    </div>
                </div>
            </div>
        </div>
    );
}
