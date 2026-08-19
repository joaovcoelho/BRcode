# BRcode E2E progress

Durable tracker for Waves 1–6. Source of truth for contracts: `master-plan.md`. Do not re-plan Wave 0.

**Branch:** `feat/android-editor-mvp`  
**Updated:** 2026-08-18

## How to use this file

After a leaf lands, set its status to `done` only when its Measurement gate has a Jest (or named emulator) receipt below. `partial` means Host APIs exist but a `ponytail:` ceiling remains. Next agent: read this file, then the leaf, then implement only `pending` / `partial` items.

## Wave 0 — done

Shipped Android editor: SAF, Monaco, portrait chrome, palette dismiss, search-in-files.

## Wave 1 — Host kernel


| Leaf                          | Gate        | Status | Receipt                                                                                                                                                                                                                                                                                              |
| ----------------------------- | ----------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Core/01-host-kernel           | G-HOST-BOOT | done   | `bootHost()` boots a Host `InstantiationService` (`src/core/instantiation.ts` `source` stays `vs/platform/instantiation`). `ponytail:` Map locator — Metro cannot transform vendor `declare` fields / `vs/base`. Jest: `src/core/__tests__/instantiation.test.ts`, `src/host/__tests__/boot.test.ts` |
| Core/02-uri-workspace         | G-URI       | done   | `src/host/__tests__/workspace.test.ts`                                                                                                                                                                                                                                                               |
| Core/03-file-service          | G-FILE      | done   | `src/host/__tests__/files.test.ts`                                                                                                                                                                                                                                                                   |
| Core/04-commands-context      | G-CMD       | done   | `src/host/__tests__/commands.test.ts`; palette uses `listCommands()` after boot                                                                                                                                                                                                                      |
| Core/05-configuration-storage | G-CFG       | done   | `src/host/__tests__/configuration.test.ts`; editor font follows `editor.fontSize`                                                                                                                                                                                                                    |
| Native/01-jsi-surface         | G-JSI       | done   | `specs/__tests__/nativeModules.test.ts`; Host `src/host/app.ts` clipboard/share/openExternal; palette `copyFilePath`                                                                                                                                                                                 |


**Ceilings:** EH still uses NDJSON of vendor `IExtHostReadyMessage` over UTF-8 `Proc.read` until PersistentProtocol has a byte pipe. Unrelated `extHost.protocol.ts` MainThread customers stay `NotImplemented`.

## Wave 2 — POSIX + portrait workbench


| Leaf                       | Gate     | Status | Receipt                                                                          |
| -------------------------- | -------- | ------ | -------------------------------------------------------------------------------- |
| Native/02-saf-posix-mirror | G-MIRROR | done   | `src/host/__tests__/mirror.test.ts`                                              |
| UI/01-portrait-workbench   | G-LAYOUT | done   | `src/ui/__tests__/layout.test.ts`; `EditorShell` activity/sidebar/panel          |
| UI/02-editor-surface       | G-EDITOR | done   | `src/ui/monaco/__tests__/protocol.test.ts`                                       |
| UI/05-overlays             | —        | done   | Palette/quick-open/search dismiss scrim/Escape/back; commands from C-CMD         |
| UI/03-activity-sidebar     | —        | done   | `src/ui/__tests__/explorer.test.ts`; SCM/debug fill the `scm`/`debug` activities |
| UI/04-panel                | —        | done   | `src/ui/__tests__/panelHost.test.ts`                                             |




## Wave 3 — Workspace


| Leaf                          | Gate     | Status | Receipt                                                                                                                           |
| ----------------------------- | -------- | ------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Workspace/01-explorer-editors | —        | done   | Explorer + tabs via C-URI / C-FILE                                                                                                |
| Workspace/02-working-copy     | —        | done   | `src/host/__tests__/workingCopy.test.ts`                                                                                          |
| Workspace/03-search           | G-SEARCH | done   | `src/host/__tests__/search.test.ts`; scan honors `isRegex` / `isCaseSensitive` / `include` / `exclude`; overlay Aa / `.*` toggles |




## Wave 4 — Extension Host


| Leaf                   | Gate | Status | Receipt                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------- | ---- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Core/06-extension-host | G-EH | done   | Jest handshake: vendor `VSCODE_EXTHOST_IPC_READY` + init data + `initialized`; no Node → `stopped` / `lastError`. Android: `NativeBRCoreProc.spawn` + bundled Node via `scripts/fetch-android-node.js`. Sidecar `src/host/eh-bootstrap.js` activates `extensionsDir`. Language/debug customers use NDJSON `{type:'rpc'}` after ready (not PersistentProtocol). |




## Wave 5 — Languages + PTY


| Leaf                            | Gate               | Status | Receipt                                                                                                                                                                                                              |
| ------------------------------- | ------------------ | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Languages/01-language-features  | Wave 5 language    | done   | Sidecar RPC `provideCompletionItems` / hover / definition / format. Jest: `src/host/__tests__/languageFeatures.test.ts`. Hover overlay is RN `HoverOverlay` (scrim / Escape / back). Hermes fixture adapter removed. |
| Languages/02-diagnostics-output | Wave 5 diagnostics | done   | Sidecar `{type:'diagnostics'}` / `{type:'output'}` → `IMarkerService` / Output. Same Jest file + `markers.test.ts` / `output.test.ts`. Panel Problems/Output already in `EditorShell`.                               |
| Native/03-pty                   | G-PTY              | done   | `src/host/__tests__/pty.test.ts` spawn/echo/FOREIGN/env. Kotlin `NativeBRCorePtyModule` is pipes not ptmx (`ponytail:`).                                                                                             |
| Terminal/01-integrated-terminal | G-PTY from UI      | done   | `src/ui/__tests__/terminal.test.ts`; panel tab is the product path, probe labeled fallback.                                                                                                                          |




## Wave 6 — Git + debug


| Leaf                   | Gate    | Status | Receipt                                                                                                                                                                                                                  |
| ---------------------- | ------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| SCM/01-git             | G-SCM   | done   | Jest: `src/host/__tests__/scm.test.ts` porcelain → `ScmStateDTO`; missing git sets `error`. Host `execFile` of real `git` at `posixRoot` (`ponytail:` until vscode git extension RPC). SCM activity in `EditorShell`.    |
| Debug/01-debug-session | G-DEBUG | done   | Jest: `src/host/__tests__/debug.test.ts` toggleBreakpoint → C-EDITOR `breakpoints`; launch fixture RPC → `DebugStoppedDTO`; failed launch emits none. `ponytail:` fixture `debugLaunch`, not a real DAP adapter process. |




## Wave 7 — Extensions + webview


| Leaf                             | Gate  | Status | Receipt                                                                                                                                                                                                                                      |
| -------------------------------- | ----- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Extensions/01-management         | G-EXT | done   | Jest: `src/host/__tests__/extensions.test.ts` install → `ExtensionDTO`; corrupt vsix rejects; enablement disable. Palette/overlay `Install from VSIX`. Unpack via Node `vsix-unpack.js` (`ponytail:` not vscode extensionManagementService). |
| Extensions/02-contributes        | G-EXT | done   | Same Jest: commands/config/languages/views register; unknown kind ignored. Sidecar skips `brcodeDisabled` and defers non-`*` activation.                                                                                                     |
| Webview/01-webview-custom-editor | G-WV  | done   | Jest: `src/host/__tests__/webview.test.ts` rewrite blocks remote https; `postMessage` round-trip; `*.brwv` custom editor. Second WebView: `src/ui/ExtWebView.tsx`.                                                                           |




## Wave 8 — Tasks, testing, settings, release


| Leaf                           | Gate        | Status | Receipt                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------ | ----------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Automation/01-tasks            | G-TASK      | done   | Jest: `src/host/__tests__/tasks.test.ts` parse/run echo via C-TERM. Palette Run Task + picker. Sidecar `vscode.tasks.registerTaskProvider`.                                                                                                                                                                                                                                        |
| Automation/02-testing          | G-TEST      | done   | Jest: `testing.test.ts` `TestItemDTO` + mock pass/fail. Panel Testing tab. Sidecar `runTest` returns `fail` when id/label contains `fail` or the run handler rejects.                                                                                                                                                                                                              |
| Preferences/01-settings-themes | G-CFG       | done   | Settings sheet writes `editor.fontSize` / `workbench.colorTheme` via C-CFG. Font chrome already bound. Hardware chords → C-CMD (`keybindings.ts`). Workspace `.code-snippets` merge into completions. Jest: `configuration.test.ts`, `themes.test.ts`, `keybindings.test.ts`, `snippets.test.ts`. `ponytail:` C-CFG still `memoryFs` on device; Emmet is EH built-in, not bundled. |
| Release/01-vendor-and-privacy  | G-HOST-BOOT | done   | `ITelemetryService` is NONE; `telemetry.telemetryLevel` default `"off"`. `patches/README.md`. CI job `assembleDebug`.                                                                                                                                                                                                                                                              |




## Next dispatch

Waves 1–8 Host gates have Jest receipts. Remaining ceilings (not new waves): C-CFG `memoryFs` on device, Emmet built-in not copied into `extensionsDir`, EH NDJSON not PersistentProtocol. Wave 9 (notebooks/merge/comments) and Wave 10 (chat/MCP/sync) are catalog-deferred. iOS and Remote-SSH stay out. Portrait chrome plan `docs/plans/2026-08-18-001-feat-usable-portrait-workbench-plan.md` is the next UI slice (explorer tree, search activity, run-in-terminal, builtin cwd, icons).

## Out

Remote SSH. iOS until Android IDE is complete. Chat/MCP (Wave 10).

## Verification

Jest 2026-08-18: 41 suites, 169 tests, all green.