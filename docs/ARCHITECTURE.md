# BRcode Architecture

BRcode is a native Android editor. Shipping stack is a bare React Native 0.87 host (Hermes + Fabric), not Expo and not Flutter.

## Runtimes

- Fabric chrome in `src/ui`: start screen (create/open folder), burger file tree, command menu, tabs, command palette, quick open, search in files, status bar, in-app terminal overlay. Palette, quick open, search, and name prompts dismiss on outside tap, hardware Escape, and Android back.
- Hermes HeadlessHost in `src/services` (vscode-shaped file adapters)
- Chromium WebView for monaco-editor 0.55.1 (ITextModel stays in the WebView). Host messages cover load/save, find/replace, go-to-line, word wrap, and font size. Completions, hover, go-to-definition, and format document use a Host fixture adapter until Extension Host RPC exists. The hidden Monaco textarea is stretched over the editor so Android IME can type.
- Native: C++ TurboModule `NativeBRCore` (architecture ping) and Kotlin TurboModule `NativeBRCoreFS` (SAF + `sh -c` probe + last-workspace prefs)

`vendor/vscode` is pinned at 1.133.0 for types. The Extension Host is deferred. `src/ui` must not import `vs/*`.

## File access

Android Storage Access Framework (`OPEN_DOCUMENT_TREE`) with persistable permissions. Every read/write/create/rename/delete/copy URI is checked as a child of the granted tree. No `MANAGE_EXTERNAL_STORAGE`. Last granted tree URI is stored in app preferences and restored on launch when the grant still exists. Create and copy use `application/octet-stream` so the requested filename is kept (plain-text MIME made the provider append `.txt`).

## Terminal

Product terminal is a C-PTY session in the panel Terminal tab (`cwd = posixRoot`); the `sh -c` probe is fallback only. Problems lists Host `MarkerDTO`s; Output shows a named utf8 channel buffer.

## Version

App version `1.133.0-r1` (VS Code 1.133.0, BRcode revision 1).

## Full-IDE program

The shipped host is Wave 0 of `docs/plans/BRcode_e2e/master-plan.md`. Later waves boot VS Code's InstantiationService, a POSIX mirror of the SAF folder, a Node Extension Host sidecar, and portrait workbench parts. Leaf plans under `docs/plans/BRcode_e2e/` are the dispatch units. UI still must not import `vs/*`.
