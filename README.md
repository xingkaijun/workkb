# WorkKB Dropper

WorkKB Dropper is an Electron + React + TypeScript desktop app for importing files into a target WorkKB folder with configurable date-based organization.

## Tech
- Electron (main + preload)
- React + Vite (renderer)
- TypeScript end-to-end
- electron-builder for Windows packaging

## Development

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
```

## Package for Windows

```bash
npm run package:win
```

Output installers are written to `release/`.

## MVP Features
- Drag-and-drop or file-picker import queue
- Destination folder selection
- Date folder mode (`YYYY-MM-DD`, `YYYY-MM`, or none)
- Filename preservation toggle
- Persistent settings in Electron user data
- Import activity log with success/failure rows
