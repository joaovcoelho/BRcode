# BRcode Architecture

BRcode is a native Android editor. Shipping stack is a bare React Native 0.87 host (Hermes + Fabric), not Expo and not Flutter.

## Runtimes

- Fabric chrome in `src/ui`: start screen (create/open folder), burger file tree, command menu, tabs, command palette, quick open, search in files (regex/case), status bar, activity sidebar (explorer/SCM/debug/extensions), panel (terminal/problems/output/testing). Palette, quick open, search, and name prompts dismiss on outside tap, hardware Escape, and Android back. Hardware chords dispatch C-CMD. Local `.vsix` installs from the extensions activity.
- Hermes Host in `src/host` / `src/core` (Host InstantiationService locator, file/command/config services)
- Chromium WebView for monaco-editor 0.55.1 (ITextModel stays in the WebView). Completions, hover, definition, format, and diagnostics come from the Node Extension Host over NDJSON RPC onto C-EDITOR. The hidden Monaco textarea is stretched over the editor so Android IME can type.
- Native: C++ TurboModule `NativeBRCore` (architecture ping), Kotlin `NativeBRCoreFS` (SAF + last-workspace prefs), `NativeBRCoreProc` (node/git spawn), `NativeBRCorePty` (workspace PTY), `NativeBRCoreApp` (clipboard, share, openExternal, appDirs)

`vendor/vscode` is pinned to `VSCODE_VERSION` in `src/host/version.ts`. The Extension Host is a bundled Node sidecar (`eh-bootstrap.js`). `src/ui` must not import `vs/*`.

## File access

Android Storage Access Framework (`OPEN_DOCUMENT_TREE`) with persistable permissions. Every read/write/create/rename/delete/copy URI is checked as a child of the granted tree. No `MANAGE_EXTERNAL_STORAGE`. Last granted tree URI is stored in app preferences and restored on launch when the grant still exists. Create and copy use `application/octet-stream` so the requested filename is kept (plain-text MIME made the provider append `.txt`). Git and the PTY use `posixRoot` (`file://`), never `brcode-saf:`.

## Terminal

Product terminal is a C-PTY session in the panel Terminal tab (`cwd = posixRoot`); the `sh -c` probe is fallback only. Problems lists Host `MarkerDTO`s; Output shows a named utf8 channel buffer.

## HTML preview

- `src/ui/HtmlPreview.tsx` shows the page; `src/host/pageScripts.ts` keeps which files may run scripts, in app storage and per folder, so nothing in a project can grant it. A folder in restricted mode runs none.
- Each allowed page has a random address, `https://p<hex>.brcode.invalid`, that `BrcodeWebViewClient` answers from the opened folder (`PreviewPages.kt`). It refuses hidden files, files outside the folder (also through links), `http` and the phone's own servers. The page has no bridge to the app.
- "Open in External Browser" serves the same page from the extension host on `127.0.0.1` with a secret in the address (`src/sidecar/pageServer.ts`). Revoking the permission closes it.
- `brcode preview <file.html>` (`src/host/brcode-cli.js`) writes a request into `files/preview`, which the extension host watches (`src/sidecar/previewRequests.ts`), because agents run commands without a terminal. It is also a program in `bin`, so shells that do not read the profile find it.

## Version

`src/host/version.ts` holds both versions: `VSCODE_VERSION` (the pinned engine, for extension compatibility) and `BRCODE_VERSION` (the app).
Upgrade VS Code with `node scripts/upgrade-vscode.js <tag>`.

## Full-IDE program

The shipped host is Waves 0–8 of `docs/plans/BRcode_e2e/master-plan.md` (Host kernel, URI/file/commands, Node EH, languages/PTY, git SCM, fixture debug, local vsix, second WebView, tasks, testing panel, settings, telemetry off). Gate receipts: `docs/plans/BRcode_e2e/progress.md`. UI still must not import `vs/*`. User settings still live in an in-memory C-CFG map (`ponytail:` disk `ConfigFs` when a sync posix adapter exists). Emmet is the vscode built-in on EH, not a second expander.
