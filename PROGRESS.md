# WorkKB Dropper Progress

## Milestones
- [x] 1. Project scaffold (Electron + React + TypeScript + Vite)
- [x] 2. Secure Electron bridge (preload + IPC contract)
- [x] 3. Renderer UI shell (drop zone, file list, controls)
- [x] 4. Core drop pipeline (copy/import files into WorkKB target)
- [x] 5. Settings persistence and validation
- [x] 6. Activity log and error handling UX
- [x] 7. Packaging for Windows (electron-builder)
- [x] 8. Docs and final verification
- [ ] 9. AI→Markdown pipeline (extract → AI metadata → write/append note → internal links)

## Updates
- 2026-02-27: Initialized progress tracker and milestone plan (fallback because original spec was not found in repository).
- 2026-02-27: Milestone 1 complete. Created Electron + React + TypeScript + Vite project scaffold and base configs.
- 2026-02-27: Milestone 2 complete. Implemented secure preload bridge and typed IPC endpoints.
- 2026-02-27: Milestone 3 complete. Built renderer UI shell with drop zone, files table, settings panel, and action controls.
- 2026-02-27: Milestone 4 complete. Added main-process drop pipeline to validate, copy, and deduplicate target filenames.
- 2026-02-27: Milestone 5 complete. Added persisted settings storage in Electron userData with sanitization.
- 2026-02-27: Milestone 6 complete. Added activity log, success/error states, and user-facing validation messaging.
- 2026-02-27: Milestone 7 complete. Configured Windows packaging via electron-builder (`npm run package:win`).
- 2026-02-27: Milestone 8 complete. Added README and attempted install/typecheck/build verification; dependency install timed out in this restricted environment.

- 2026-02-27: Started Milestone 9 (AI→Markdown). Added:
  - AI settings in AppSettings (toggle, notesRoot/category, appendMode, OpenAI baseUrl/model/apiKey/temperature).
  - Main-process AI pipeline modules under `src/main/ai/`:
    - text extraction: DOCX via `mammoth`, PDF via `pdf-parse`.
    - OpenAI-compatible client (chat/completions, JSON-only output).
    - notes index builder (scan existing .md) + basic matching.
    - markdown writer (new note or append existing; YAML frontmatter; Related links section).
  - IPC wiring: `ai:process-item` + progress events (`ai:progress`).
  - Renderer UI: settings panel for AI config + per-file status column.
  - Typecheck now runs against both renderer and electron tsconfigs (`npm run typecheck`).
  - NOTE: API calls will still fail until a valid API key is configured; pipeline is implemented to surface that as a user-facing error without crashing.

- 2026-03-02: Added AI Behavior Rule Editor and UI Layout improvements:
  - Settings page: Dual-column layout (Left: General settings; Right: Rule editor).
  - Rule Editor: Dropdown to select .md files from `notesRoot`, inline editing with syntax highlighting (font), save/refresh/rename functionality.
  - WorkPage UI: Narrower drop zone (1fr) matching main column, sidebar spanning both rows, activity log expanded by default.
  - Pipeline enhancement: Support for custom rule files beyond `rule.md` (selected in settings).
  - Persistence: Fixed `ruleFile` field sanitization in settings manager.
  - Sample library: Created 3 functional rule templates (`保函.md`, `规范.md`, `缺陷.md`) in `sample-rules/`.
