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
        <div className={`settings-page ${isActive ? 'active' : ''}`}>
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
                        <input className="settings-input" type="text" readOnly value={settings.destinationDir} placeholder="选择存放原文件的相对路径 (可选)" />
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
                            className="settings-input"
                            type="text"
                            value={ai.notesCategory}
                            placeholder="例如: Inbox"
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
                        <select
                            className="settings-select"
                            value={settings.dateFolderMode}
                            onChange={(e) => update({ dateFolderMode: e.target.value as AppSettings['dateFolderMode'] })}
                        >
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
                            <input
                                type="checkbox"
                                checked={settings.preserveFilename}
                                onChange={(e) => update({ preserveFilename: e.target.checked })}
                            />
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
                            <input
                                type="checkbox"
                                checked={ai.enabled}
                                onChange={(e) => updateAi({ enabled: e.target.checked })}
                            />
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
                        <input
                            className="settings-input"
                            type="text"
                            value={openai.baseUrl}
                            placeholder="https://api.openai.com/v1"
                            onChange={(e) => updateOpenAi({ baseUrl: e.target.value })}
                        />
                        <input
                            className="settings-input"
                            type="text"
                            value={openai.model}
                            placeholder="gpt-4o"
                            onChange={(e) => updateOpenAi({ model: e.target.value })}
                        />
                    </div>
                </div>

                <div className="settings-row">
                    <div className="settings-label">
                        API 密钥
                        <div className="settings-sublabel">API Key</div>
                    </div>
                    <div className="settings-control">
                        <input
                            className="settings-input"
                            type="password"
                            value={openai.apiKey}
                            placeholder="sk-••••••••••••••••"
                            onChange={(e) => updateOpenAi({ apiKey: e.target.value })}
                        />
                    </div>
                </div>

                <div className="settings-row">
                    <div className="settings-label">
                        接口端点模式
                        <div className="settings-sublabel">Endpoint Mode</div>
                    </div>
                    <div className="settings-control">
                        <select
                            className="settings-select"
                            value={openai.endpointMode}
                            onChange={(e) => updateOpenAi({ endpointMode: e.target.value as any })}
                        >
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
                        <input
                            className="settings-input"
                            type="number"
                            step="0.1"
                            min="0"
                            max="2"
                            value={openai.temperature}
                            placeholder="Temp"
                            onChange={(e) => updateOpenAi({ temperature: Number(e.target.value) })}
                        />
                        <input
                            className="settings-input"
                            type="number"
                            value={ai.maxCharsForAi}
                            placeholder="Max Chars"
                            onChange={(e) => updateAi({ maxCharsForAi: Number(e.target.value) })}
                        />
                    </div>
                </div>
            </div>

        </div>
    );
}
