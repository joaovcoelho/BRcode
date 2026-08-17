# BRcode Architecture

BRcode is a native Android editor. This MVP is a bare React Native 0.87 host (Hermes + Fabric), not Expo.

## Runtimes

- Fabric chrome in `src/ui` (file tree, Save, empty state)
- Hermes HeadlessHost in `src/services` (vscode-shaped file adapters)
- Chromium WebView for monaco-editor 0.55.1 (ITextModel stays in the WebView)
- Native: C++ TurboModule `NativeBRCore` (ping) and Kotlin TurboModule `NativeBRCoreFS` (SAF)

`vendor/vscode` is pinned at 1.133.0 for types. The Extension Host is deferred. `src/ui` must not import `vs/*`.

## File access

Android Storage Access Framework (`OPEN_DOCUMENT_TREE`) with persistable permissions. Every read/write URI is checked as a child of the granted tree. No `MANAGE_EXTERNAL_STORAGE`.

## Version

App version `1.133.0-r1` (VS Code 1.133.0, BRcode revision 1).
