# WorkKB Dropper

WorkKB Dropper is an Electron desktop app for importing local files into WorkKB and optionally turning files or pasted text into Markdown notes with AI.

## What it does

- Import files by drag and drop or file picker
- Copy source files into an archive folder with optional date-based subfolders
- Generate Markdown notes from files or plain text
- Append generated content to an existing note
- Edit and switch AI rule files inside the app
- Preview AI output before writing notes

## Stack

- Electron
- React + Vite
- TypeScript
- electron-builder

## Main flow

1. Add files or paste text
2. Optionally archive the original files into `destinationDir`
3. Extract text and call an OpenAI-compatible API
4. Create a new note or append to an existing one under `notesRoot`

## Key settings

- `destinationDir`: archive folder for original files
- `notesRoot`: knowledge base root folder
- `notesCategory`: subfolder for new notes
- `ruleFile`: active AI behavior rule (stored in `notesRoot/_rules/`)
- `openai.baseUrl` / `openai.model` / `openai.apiKey`: model connection settings

## Rule files

AI behavior rules are stored in the `_rules/` subdirectory under your knowledge base root:

```
notesRoot/
  _rules/
    保函.md
    缺陷.md
    规范.md
    ...
  other-notes/
```

The app comes with sample rules in `sample-rules/`. On first launch with a configured `notesRoot`, these samples are copied to the `_rules/` directory.

## Development

```bash
npm install
npm run dev
```

## Typecheck

```bash
npm run typecheck
```

## Build

```bash
npm run build
```

## Package for Windows

```bash
npm run package:win
```

Build output is written to `release/`.
