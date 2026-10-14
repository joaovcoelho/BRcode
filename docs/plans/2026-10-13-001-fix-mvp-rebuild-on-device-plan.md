---
title: BRcode MVP Rebuild On Device - Plan
type: fix
date: 2026-10-13
artifact_contract: ce-unified-plan/v1
artifact_readiness: implementation-ready
product_contract_source: ce-plan-bootstrap
execution: code
origin: docs/plans/BRcode_e2e/master-plan.md
---

# BRcode MVP Rebuild On Device - Plan

## Goal Capsule

- **Objective:** Make the master-plan success journey work on a real Android device. The user opens a folder, edits with IntelliSense, runs a terminal command, commits with git, debugs a program, and installs an extension, in a portrait UI that is usable one-handed.
- **Authority:**
  1. `TDD - BRcode.pdf`: product intent. It requires a headless core with a native shell, injection over patching, a Termux-like terminal, Monaco in a WebView, hybrid versioning and BSL 1.1.
  2. `docs/plans/BRcode_e2e/master-plan.md`: non-negotiables, frozen C-* contracts, stop-the-line rules.
  3. This plan.
  4. `docs/plans/2026-08-18-001-feat-usable-portrait-workbench-plan.md`, for UI intent only, where it does not conflict.
- **Execution profile:** Four phases, A → B → C → D. After each phase the emulator path must still work: open folder, edit, save, resume.
- **Stop if:**
  - Work needs Expo, Flutter, the desktop workbench DOM as UI, the Extension Host on Hermes, `MANAGE_EXTERNAL_STORAGE`, or in-place edits to `vendor/vscode`.
  - A C-* field would be renamed.
  - A phase cannot reach its emulator receipt.
- **Tail:** `ce-work`. Commits are per unit, on branch `feat/android-editor-mvp`.

---

## Product Contract

### Summary

Rebuild Waves 1–8 so that every claimed gate is true on device. Phase A makes editing safe and usable, including the per-workspace mirror. Phase B makes Node and the terminal real. Phase C ships git with a commit flow. Phase D replaces the fake Extension Host with the vendor host and adds real Node debugging. The phase work also carries the low-risk dependency bumps and real codicon icons.

### Problem Frame

`progress.md` marks Waves 1–8 done. Every receipt there is a Jest test that mocks native modules and the Extension Host. On the API 34 emulator on 2026-10-13, the journey broke at almost every step:

- **Engine:**
  - SELinux blocks the bundled Node: `avc: denied { execute_no_trans } .../files/node/node`. So the Extension Host, VSIX unpack, debug and `node` in the terminal never run.
  - Every workspace shares the same `posixRoot`, the app `filesDir`.
  - The mirror copies text only and aborts on the first file it cannot read.
  - `syncToSaf` deletes SAF files that are missing from `posixRoot`, which is a data-loss hazard.
  - The Extension Host is a 550-line hand-written `vscode` shim.
  - Debug echoes the breakpoint line back.
  - Testing passes or fails based on the test's label.
  - No git binary ships.
  - The terminal uses pipes with no `PATH`.
  - Settings live in memory only.
- **UI:**
  - Tapping in the editor does not move the cursor.
  - Back exits the app and loses unsaved edits.
  - The keyboard covers the panel.
  - The command palette overflows its card.
  - Drawers draw under the status bar and cover the activity bar.
  - Icons are emoji.
  - A folder `demo` is named "Download".
  - `tsc` fails.

### Requirements

**Data safety**
- R1. No sync or editor action deletes or truncates a user file in the SAF folder unless the user deleted that file in BRcode.
- R2. Unsaved buffers and open tabs survive Back, app switch, process death and relaunch.
- R3. Each opened folder has its own POSIX workspace directory. The mirror copies every file except `.brcode/cache` byte-exact in both directions, with no size or encoding limit.
- R4. The workspace name is the last segment of the picked folder.

**Editing**
- R5. A tap places the caret at the tap point. Long-press and drag select text. The soft keyboard types at the caret.
- R6. An extra-keys row gives Tab, Esc, arrow keys, and common brackets and symbols while the keyboard is open.
- R7. IntelliSense (completions, hover, diagnostics) works offline for TS/JS/JSON/CSS/HTML. Other languages get it from installed extensions whose language features run in-process or as Node/JS servers.
- R8. With no file open, the editor shows a welcome state and accepts no input.

**Workbench UI**
- R9. The keyboard never covers the panel input or the editor caret.
- R10. Overlays fit inside the safe area and scroll their content. The activity bar stays reachable while a drawer is open.
- R11. Activity bar, title actions and explorer use codicon vector icons. No emoji.
- R12. The title shows the open folder and the active file. The panel height adapts to the keyboard and keeps a minimum editor height. Panel tabs scroll.
- R13. "New folder" creates a directory.

**Runtime**
- R14. Bundled executables (Node, git) exec on targetSdk 36 devices with 4 KB pages. git is also 16 KB-aligned. Node is limited by its upstream build, see Deferred.
- R15. The terminal is a real PTY in the workspace directory. It supports resize, exit status, Ctrl-C, and `PATH` containing `node` and `git`.
- R16. "Run" executes the active `.js`/`.mjs`/`.ts` file with Node in the terminal.

**Git**
- R17. The SCM view shows branch and changes. It supports stage, unstage, discard, commit with a message, a per-file diff, and recent log.
- R18. `git` works from the terminal for local operations.

**Extensions and debug**
- R19. The vendor VS Code extension host runs under bundled Node and activates extensions from the local `.vsix` install path.
- R20. Extension commands, completion, hover, definition, diagnostics and output channels reach the UI.
- R21. Installed extensions and their enablement persist across restarts.
- R22. Debug launches the active JS/TS file. It stops on breakpoints, shows the stop line and top-frame variables, and supports continue, step over and stop.

**Hygiene**
- R23. `npm run typecheck`, `npm test` and `npm run lint` pass. `assembleDebug` builds.
- R24. Dependencies bump to RN 0.87.1 and `@react-native/*` 0.87.1, Node sidecar 24.21.0, react-native-safe-area-context 5.10.1, @types/react 19.3.0 and the Gradle wrapper 9.8.1.
- R25. `progress.md` marks a gate done only with an emulator receipt: date, AVD, observed result, and the screenshot and logcat paths from `scripts/device-smoke.sh`.

### Scope Boundaries

- Out:
  - VS Code pin bump to 1.141.
  - React 19.3, AGP 9.4, Kotlin 2.4, NDK r30, targetSdk 37, Node 26.
  - Waves 9–10, iOS, Remote-SSH, and marketplace HTTP (local `.vsix` only).
- Out: full VT100 screen emulation. The terminal is line mode, so full-screen TUIs are unsupported.
- Out: git hooks, npm `.bin` shims and `#!` scripts in the workspace. Android W^X blocks script exec from app data, so run them through their interpreter, for example `node x.js`.
- Out: extensions that exec bundled native binaries or scripts from their install directory (gopls, rust-analyzer, clangd). They hit the same W^X boundary.

#### Deferred to Follow-Up Work

- monaco-editor 0.55.1 → 0.57.0, as its own PR because of the 0.56 ESM reorg.
- git push/pull/clone over HTTPS with a token. This needs `libgit-remote-http.so` (static curl + OpenSSL), a bundled `cacert.pem` and `GIT_SSL_CAINFO`. Phase C ships local-only git.
- A 16 KB-page-aligned Node build (NDK build with `-z max-page-size=16384`). The upstream Node builds fetched today are 4 KB-aligned and cannot exec on 16 KB-page devices.
- The vscode.git extension as the SCM engine. Phase C keeps the CLI-backed `scm.ts`.
- Bundled typescript-language-features plus tsserver, about 23 MB. Monaco workers own TS/JS for now.
- Real webview panels (G-WV) and the testing API (G-TEST) through the vendor Extension Host. Phase D removes their fakes and reports them as unavailable.
- Extension-contributed debuggers through `MainThreadDebugService`.
- An exec shim (termux-exec style) or proot for shebang scripts and hooks.
- Python in the terminal. TDD Fase 3 names `python` as an example. It needs its own NDK-built interpreter, packaged like Node (KTD3).

### Sources

- On-device audit: AVD `brcode34` (API 34), 2026-10-13. Screenshots were taken during the audit. Key logcat line: `avc: denied { execute_no_trans }`.
- Root causes: `scripts/copy-monaco.js:36-39` (the textarea overlay eats taps); `src/ui/EditorShell.tsx:333-342` (Back only while the panel is open); `android/gradle.properties:44` `edgeToEdgeEnabled=true` (adjustResize is ignored); `src/host/workspace.ts:97-102` (decode before match gives "Download"); `src/host/mirror.ts:63-96` (destructive walk of `filesDir`); `src/core/configuration.ts:177-191` (`memoryFs` default); `NativeBRCoreProcModule.kt:171-192` (Node exec'd from `filesDir`); `src/core/extHost.ts:434-477` (no line carry across reads).
- Android exec: Android 10 behavior changes (W^X); Briar MR 1279 (executables in `jniLibs`); Termux APKLF (issue 2155); 16 KB page-size guidance (developer.android.com/guide/practices/page-sizes).
- PTY: bionic `openpty`/`forkpty` at API 23+. Termux `terminal-emulator` `termux.c` is Apache-2.0.
- Extension Host: `vendor/vscode/src/bootstrap-fork.ts:150`; `services/extensions/common/extensionHostProtocol.ts`; `electron-browser/localProcessExtensionHost.ts:470-585`; `base/parts/ipc/common/ipc.net.ts:263-300`; `services/extensions/common/rpcProtocol.ts`; `server/node/extensionHostConnection.ts:249-290`.
- Debug: vscode-js-debug standalone `dapDebugServer.js`, with `startDebugging` child sessions as in nvim-dap 0.5.0.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **Vendor Extension Host, staged last.** Phase D runs vendor `extensionHostProcess` under bundled Node, after A–C. (session-settled: user-directed — chosen over hardening the hand-written shim or deferring the Extension Host: real extensions must load.)
- KTD2. **git is a bundled native binary.** Cross-compile git for bionic with the NDK. Ship it as `libgit.so` for local operations (`NO_CURL`, no OpenSSL), matching master-plan D5. Remote helpers are deferred. (session-settled: user-directed — chosen over isomorphic-git or libgit2 via JNI: real git CLI in the terminal and the vscode.git path later.)
- KTD3. **Executables live in `jniLibs` as `lib*.so`.** Set `packaging.jniLibs.useLegacyPackaging = true` and exec from `applicationInfo.nativeLibraryDir`.
  - A symlink farm in `filesDir/bin` (`node`, `git`) and in `filesDir/git-core` gives fixed names.
  - The farm is rebuilt when the stored `nativeLibraryDir` differs. The path changes on every app update.
  - Rationale: this is the only exec path SELinux allows at targetSdk ≥ 29. Verified by the logcat denial.
  - Fetch and build scripts check ELF `NEEDED` entries with `llvm-readelf -d`, and fail on `libc++_shared.so`. They check LOAD alignment with `llvm-readelf -lW`: fail for binaries we build (git), warn for upstream Node.
- KTD4. **The mirror is native, byte-exact and manifest-based.**
  - `posixRoot = filesDir/workspaces/<workspaceId>`. `workspaceId` is the first 16 hex characters of the tree URI's sha256.
  - Kotlin streams bytes between SAF documents and files, so the JS text path is out of the loop.
  - A per-workspace manifest records `path → {size, safMtime, posixMtime}` at the last sync. A three-way compare classifies each path as created, changed, deleted or conflict. When a SAF provider reports no mtime, the manifest stores a content sha256 for that path instead.
  - **Manifest safety (R1):**
    - A manifest entry is written only after the path is confirmed present on both sides.
    - A path with a per-path error keeps its previous entry, or none.
    - The manifest is written atomically (temp file plus rename) at the end of each sync.
    - Only a path present in the manifest and missing on one listed side counts as a delete.
    - If a directory listing fails on either side, every path under it is "unknown" for that run: no copy, no delete.
    - If either root is missing or unlistable, the sync aborts with no writes and reports the error.
  - **Unmanifested on both sides:** equal size plus equal sha256 is recorded as in sync. Anything else is a conflict.
  - **Conflicts:**
    - Outside `.git`, the SAF copy wins and the POSIX copy is saved as `<name>.brcode-conflict`.
    - Inside `.git`, POSIX wins and no conflict copy is written. A copy like `refs/heads/main.brcode-conflict` would be a valid ref.
    - Each conflict is reported to the UI.
  - **Sync points:**
    - Folder open and app resume: full three-way sync, which lists both trees.
    - Save: write the file to POSIX, then to SAF. If the SAF copy changed since the manifest, keep the SAF copy and save the buffer as a conflict copy.
    - After every terminal command, task exit or SCM operation: a POSIX-scoped sync. It is a stat-only walk of `posixRoot` against the manifest that pushes created, changed and deleted POSIX paths to SAF, with one SAF stat per affected path. SAF is not listed.
    - The palette command "Sync Workspace": full three-way sync.
  - `.git` is mirrored so commits persist in the user's folder. `.brcode/cache` is excluded.
- KTD5. **The PTY is JNI forkpty in the existing CMake target.** It is derived from Termux `termux.c` (Apache-2.0, attribution in NOTICE).
  - A per-session waiter thread reports the exit code.
  - Env: `PATH=filesDir/bin:/system/bin`, `HOME=filesDir/home`, `TMPDIR`, `LD_LIBRARY_PATH=nativeLibraryDir`, `ENV=filesDir/etc/mkshrc`, `TERM=xterm-256color`, and the git env from KTD7.
  - The shell stays `/system/bin/sh`.
  - Output keeps the existing poll API. The reader decodes UTF-8 with a carry buffer.
  - The default `mkshrc` prompt emits an OSC marker (`ESC ] 633 ; D BEL`, VS Code shell-integration style) after each command. The renderer strips it and fires the POSIX-scoped sync (KTD4).
  - A `specialUse` foreground service runs while any PTY, sidecar or debug session is alive. Android 12+ otherwise freezes or kills child processes when the app is in the background.
- KTD6. **The terminal renderer is line mode.** It strips ANSI escapes and handles `\r`, `\b` and clear-screen, inside a scrollable monospace view that keeps a 5000-line buffer.
  - Input model: a single-line input row submits the line plus `\n`. The shell's echo is the only echo. The extra-keys row sends raw bytes: Ctrl chords, `^C`, `^D`, arrows as escape sequences.
  - Output text is selectable for copy. Paste goes into the input row. Auto-scroll pauses while the user is scrolled up. `ponytail:` comment: xterm.js in a WebView when full-screen TUIs matter.
- KTD7. **git runs through the CLI with a fixed environment.**
  - Env: `GIT_EXEC_PATH=filesDir/git-core`, `GIT_TEMPLATE_DIR` (empty dir), `GIT_CONFIG_NOSYSTEM=1`, `HOME`, `GIT_PAGER=cat`, `GIT_EDITOR=true`. Proc and PTY share this env.
  - `scm.ts` grows stage, unstage, discard, commit, diff (HEAD blob vs working file) and log by calling `Proc.execFile`.
  - Errors map to typed states: `NO_REPO` ("not a git repository"), `NEEDS_IDENTITY`, and `UNBORN_HEAD` (diff against an empty original).
  - Build: a reproducible script, `scripts/build-android-git.sh`, using Docker and the NDK. It produces release artifacts linked with `-z max-page-size=16384`. `scripts/fetch-android-git.js` downloads them and pins sha256, like the Node fetch. The git source offer (GPLv2) goes in NOTICE.
- KTD8. **The Extension Host is split into a renderer sidecar and the vendor host.**
  - A Node "renderer sidecar" (`src/sidecar/`) is bundled with esbuild from vendor source. It owns `PersistentProtocol` and `RPCProtocol` to the vendor host over a unix socket (`VSCODE_EXTHOST_IPC_HOOK`). It implements hand-written MainThread customers against the vendor `*Shape` interfaces.
  - Hermes keeps the NDJSON-over-stdio channel to the sidecar, in `src/core/extHost.ts`.
  - The Android EH layout ships only the `node_modules` that the bundles import. Native addons are replaced by JS shims through esbuild aliases or stub packages: `@vscode/spdlog` becomes a JS rotating file logger, file watchers fall back to polling, and the native watchdog is skipped with `parentPid: 0`. The build fails if any `.node` file remains in `assets/eh`.
  - Output channels are file-backed in the vendor host. The sidecar handles `$register` by recording the log file URI, and on each `$update` it tails the file from the last offset and forwards the new text.
  - Rationale: the RPC id table is a u8 assigned by declaration order. Only bundling vendor code keeps it correct across bumps. Hermes cannot load `vs/base` and has no binary socket.
- KTD9. **IntelliSense ownership is split.** Monaco's built-in workers own TS/JS/JSON/CSS/HTML. They already work on device. Extension Host providers register per language selector and are merged in the WebView.
  - Document sync: `bufferText` carries an incrementing `versionId`. The WebView flushes any pending `bufferText` before it sends a `complete`, hover or definition request, and the request carries that `versionId`. The sidecar applies it with `$acceptModelChanged` as a whole-document replace before it calls `$provide*`.
  - `contributes.snippets` is a renderer-side contribution. The host snippet loader reads it from enabled extension manifests.
- KTD10. **Debug uses standalone js-debug.** The sidecar runs `dapDebugServer.js` from the vscode-js-debug release. It drives it with a minimal DAP client that handles `startDebugging` child sessions and uses `console: internalConsole`. Rationale: the extension path needs the full `MainThreadDebugService`, which is deferred.
- KTD11. **Persistence uses the existing `ConfigFs` seam on real files.**
  - It is backed by a small posix read/write in `NativeBRCoreFS`, using paths under `filesDir/user`.
  - Hot exit writes tabs and dirty buffer text to `filesDir/user/hot-exit/<workspaceId>.json`. Writes are debounced at 500 ms and also flushed when `AppState` changes to background.
  - Each dirty tab stores its base file size and mtime. On restore, if the file on disk differs, the tab shows a banner with "Keep my edits" and "Reload from disk", and save is blocked until the user picks one.
- KTD12. **Editor touch goes native.**
  - Start with a device spike. With the overlay removed, record Gboard typing, autocorrect commits and backspace across a composition, and check `editContext` support in the WebView.
  - If the spike passes, remove the full-editor `textarea.inputarea` overlay and let Monaco's own pointer handling place the caret.
  - If it fails, keep a narrowed overlay: `pointer-events:none` so taps reach Monaco, with the textarea focused and positioned at the caret on tap.
  - Settle this on device. Unit tests cannot prove IME.
- KTD13. **Icons are codicons.** Copy `monaco-editor/esm/vs/base/browser/ui/codicons/codicon/codicon.ttf` into `android/app/src/main/assets/fonts/`. A typed name→codepoint map comes from `vendor/vscode/src/vs/base/common/codiconsLibrary.ts`. Codicons are CC-BY-4.0, attributed in NOTICE. No new dependency.
- KTD14. **The keyboard inset comes from `Keyboard` events.** With edge-to-edge on, `adjustResize` no longer resizes the window. The root layout pads its bottom by the IME height from `keyboardDidShow`/`keyboardDidHide`. No new dependency.
  - While the keyboard is visible, the panel height is clamped to the space left after a 120 dp minimum editor height and the extra-keys row.
  - After each resize the host sends the C-EDITOR message `{type:'revealCaret'}`, which runs Monaco `revealPositionInCenterIfOutsideViewport`.
- KTD15. **EditorShell is split only where a unit touches it.** Each touched concern moves into a hook or component: tabs/buffers, file ops, terminal, overlays, activity views. A big-bang rewrite is out.
- KTD16. **A receipt is an emulator run.** U1 creates `scripts/device-smoke.sh`, and each phase extends it with its journey steps. Each phase ends with a scripted smoke run plus a manual journey check. `progress.md` records date, AVD, result, and the saved screenshot and logcat paths per gate. Desktop-Node integration tests (real `node` child processes, no mocks) cover the sidecar, the Extension Host handshake and git env logic.

### High-Level Technical Design

Process topology after Phase D:

```mermaid
flowchart TB
  UI[Hermes: src/ui Fabric chrome] --> HOST[Hermes: src/host + src/core]
  HOST -->|C-EDITOR postMessage| MON[WebView: Monaco + TS/JSON/CSS/HTML workers]
  HOST -->|TurboModules| NAT[Kotlin/C++: FS mirror, Proc, PTY forkpty, App]
  HOST -->|NDJSON over stdio via Proc| SIDE[Node: renderer sidecar src/sidecar]
  SIDE -->|unix socket PersistentProtocol + RPCProtocol| EH[Node: vendor extensionHostProcess]
  EH --> EXT[installed extensions]
  SIDE -->|DAP over TCP localhost| DBG[Node: js-debug dapDebugServer]
  DBG --> PROG[Node: debuggee]
  NAT -->|exec from nativeLibraryDir| BIN[libnode.so / libgit.so via filesDir/bin symlinks]
```

Mirror three-way sync, per path, comparing the manifest with the current SAF and POSIX state:

```mermaid
flowchart TB
  S[path] --> M{in manifest?}
  M -->|no| N{exists on}
  N -->|SAF only| C1[copy SAF to posix]
  N -->|posix only| C2[copy posix to SAF]
  N -->|both, same size + sha256| OK[record]
  N -->|both, differ| CF[conflict: outside .git SAF wins + .brcode-conflict copy; inside .git posix wins]
  M -->|side unlistable| UNK[unknown: no copy, no delete]
  M -->|yes| D{changed vs manifest}
  D -->|SAF changed only| C1
  D -->|posix changed only| C2
  D -->|both changed| CF
  D -->|missing on one listed side, other unchanged| DEL[delete on other side]
  D -->|missing on one side, other changed| C3[restore from changed side]
```

Phase dependency:

```mermaid
flowchart TB
  A[Phase A: U1-U7 safety, editor, UI, hygiene] --> B[Phase B: U8-U10 executables, PTY, run]
  B --> C[Phase C: U11-U12 git]
  B --> D[Phase D: U13-U17 vendor EH, languages, extensions, debug]
  C --> D
```

### Assumptions

- The Node builds fetched by `scripts/fetch-android-node.js` are PIE and run from `nativeLibraryDir`. Review checked the x86_64 binary: it needs only libc, libm, libdl and liblog, and it is 4 KB-aligned.
- RN 0.87.1 pins React 19.2.x. `@types/react` 19.3.0 is a types-only bump the user approved. If it breaks `tsc` against the 19.2 runtime, U1 pins the newest 19.2.x types and records why.
- The vendor npm install and esbuild server bundle (U13) run on the macOS host and in CI without Electron. Set `ELECTRON_SKIP_BINARY_DOWNLOAD=1`.

---

## Implementation Units

Unit index:

| U-ID | Title | Key files | Depends on |
|---|---|---|---|
| U1 | Build hygiene, dependency bumps, smoke script | `package.json`, `scripts/fetch-android-node.js`, `android/gradle/wrapper/gradle-wrapper.properties`, `scripts/device-smoke.sh`, tsc error sites | — |
| U2 | Per-workspace byte-exact mirror and identity | `src/host/mirror.ts`, `src/host/workspace.ts`, `NativeBRCoreFSModule.kt`, `specs/NativeBRCoreFS.ts` | U1 |
| U3 | Hot exit, Back handling, persisted settings | `src/ui/EditorShell.tsx` → `src/ui/useEditorTabs.ts`, `src/host/hotExit.ts`, `src/core/configuration.ts` | U2 |
| U4 | Editor touch, IME and welcome state | `scripts/copy-monaco.js`, `src/ui/MonacoEditor.tsx` | U1 |
| U5 | Workbench layout fixes | `App.tsx`, `src/ui/EditorShell.tsx`, `src/ui/layout.ts`, `src/ui/overlays/*` | U1 |
| U6 | Codicon icons, explorer polish, new-folder fix | `src/ui/icons.ts`, `src/ui/Icon.tsx`, `src/ui/FileTree.tsx` | U5 |
| U7 | Extra-keys row | `src/ui/ExtraKeys.tsx`, `src/ui/monaco/protocol.ts` | U4, U5 |
| U8 | Executables from nativeLibraryDir | `android/app/build.gradle`, `NativeBRCoreProcModule.kt`, `scripts/fetch-android-node.js` | U1 |
| U9 | Real PTY and line-mode terminal | `android/app/src/main/jni/pty.cpp`, `NativeBRCorePtyModule.kt`, `src/host/pty.ts`, `src/ui/terminal.ts` | U8 |
| U10 | Run active file and tasks on the PTY | `src/host/run.ts`, `src/host/tasks.ts` | U9, U2 |
| U11 | git build, packaging and env | `scripts/build-android-git.sh`, `scripts/fetch-android-git.js`, `NativeBRCoreProcModule.kt` | U8 |
| U12 | SCM view: stage, commit, diff, log | `src/host/scm.ts`, `src/ui/ScmView.tsx`, `src/ui/monaco/protocol.ts` | U11, U2 |
| U13 | Vendor Extension Host build and sidecar handshake | `scripts/build-eh.js`, `src/sidecar/*`, `src/core/extHost.ts` | U8 |
| U14 | Language features, documents, diagnostics, output | `src/sidecar/mainThread/*`, `src/host/languageFeatures.ts` | U13 |
| U15 | Extensions: install, persist, activate; delete the shim | `src/host/extensions.ts`, `src/sidecar/extensions.ts`, `src/host/eh-bootstrap.js` (delete) | U14, U3 |
| U16 | Real Node debugging via js-debug | `src/sidecar/dap.ts`, `src/host/debug.ts`, `scripts/fetch-js-debug.js` | U13 |
| U17 | Honest status, docs, TDD addendum, fake removal | `docs/plans/BRcode_e2e/progress.md`, `docs/ARCHITECTURE.md`, `docs/TDD-ADDENDUM-2026.md`, `README.md`, `src/host/testing.ts`, `src/host/webview.ts` | U1–U16 |

### U1. Build hygiene and dependency bumps

- **Goal:** Get `tsc` green and land the low-risk bumps.
- **Requirements:** R23, R24.
- **Dependencies:** none.
- **Files:** `package.json`, `package-lock.json`, `scripts/fetch-android-node.js`, `android/gradle/wrapper/gradle-wrapper.properties`, `scripts/device-smoke.sh` (new), `src/core/extHost.ts`, `src/host/snippets.ts`, `src/ui/terminal.ts`, `src/host/__tests__/testing.test.ts`, `src/host/__tests__/languageFeatures.test.ts`.
- **Approach:**
  1. Bump `react-native` and every `@react-native/*` to 0.87.1, `react-native-safe-area-context` to 5.10.1, `@types/react` to 19.3.0. Bump Node `VERSION` to 24.21.0 and the Gradle wrapper to 9.8.1.
  2. Fix the 23 tsc errors at their roots:
     - Use one `queueMicrotask` global declaration.
     - Guard the optional `proc.read/write/kill`.
     - Make the `snippets.ts:39` predicate return a boolean.
     - Fix the `terminal.ts` narrowing and the `Promise<void>`.
     - Add the `args` field to the test message type.
  3. Create `scripts/device-smoke.sh`. It builds, installs on `brcode34`, launches, pushes a demo project, and saves screenshots plus a logcat scan for `avc: denied` and `ReactNativeJS` errors under `build/device-smoke/<date>/`. Later phases add their journey steps (KTD16).
- **Patterns to follow:** existing `scripts/fetch-android-node.js` tag/file table.
- **Test scenarios:** `Test expectation: none -- build and type hygiene; proven by typecheck, the existing Jest suite and assembleDebug.`
- **Verification:** `npm run typecheck`, `npm test`, `npm run lint` and `./gradlew :app:assembleDebug` all pass. `scripts/device-smoke.sh` boots the app on `brcode34` and saves its artifacts.

### U2. Per-workspace byte-exact mirror and identity

- **Goal:** Each folder gets its own POSIX directory and a safe two-way byte mirror.
- **Requirements:** R1, R3, R4.
- **Dependencies:** U1.
- **Files:** `src/host/workspace.ts`, `src/host/mirror.ts`, `src/host/workingCopy.ts`, `specs/NativeBRCoreFS.ts`, `android/app/src/main/java/com/brcode/app/NativeBRCoreFSModule.kt`, `src/ui/SyncStatus.tsx` (new), `src/ui/EditorShell.tsx`, `src/host/__tests__/mirror.test.ts`, `src/host/__tests__/workspace.test.ts`.
- **Approach:**
  1. In `contentDisplayPath`, match the tree segment first, then decode. The name is the last path segment.
  2. `posixRoot` becomes `filesDir/workspaces/<id>`, with the id from KTD4. Kotlin `posixOf`/`resolveCwd` already sandbox to `filesDir`.
  3. Add native byte-copy methods to the spec: SAF document → file, and file → SAF path. The SAF side creates intermediate directories. Add a recursive stat listing for both sides that returns `{path, size, mtime, isDir}` plus per-directory listing errors. Add a streamed sha256.
  4. `mirror.ts` implements the KTD4 three-way sync and the POSIX-scoped sync, with the manifest safety rules. The manifest is stored at `filesDir/workspaces/<id>.manifest.json`, outside `posixRoot`. Sync errors are collected per path and surfaced in `MirrorStatusDTO.lastSyncError` (additive `errors`, `conflicts` and `progress` fields). They are never swallowed.
  5. On save, `workingCopy.saveActive` runs the KTD4 save path for that file only.
  6. Migration: on first open after upgrade, ignore stray files in the old shared `filesDir` root. Never sync them.
  7. Sync feedback UI:
     - First open shows a cancellable progress view with a file count.
     - The status bar shows the sync state: idle, syncing, or N errors.
     - A conflict raises a toast that opens the conflict copy.
     - Tapping the error count lists each failed path with its reason.
- **Execution note:** Write the characterization and three-way tests first. This is the data-loss path.
- **Patterns to follow:** `memoryPosix` and `fakeSaf()` in `src/host/__tests__/mirror.test.ts`. Kotlin child-of-tree checks in `NativeBRCoreFSModule.kt`.
- **Test scenarios:**
  - A tree URI `primary%3ADownload%2Fdemo` names the workspace `demo`. Covers R4.
  - Two workspaces get different `posixRoot` values. A file created in one is absent in the other.
  - First open copies a 5 MB binary file and a nested empty directory byte-exact to POSIX.
  - A file deleted in POSIX that is in the manifest and unchanged in SAF is deleted in SAF.
  - A SAF file absent from the manifest and from POSIX is copied to POSIX, not deleted. Covers R1.
  - When both sides changed outside `.git`, the SAF content wins in POSIX and the POSIX content is kept as `.brcode-conflict`. Inside `.git`, POSIX wins with no conflict copy.
  - An unreadable SAF file records an error for that path, and the other files still sync.
  - A path that errored in sync N is not deleted in sync N+1. Covers R1.
  - A sync killed midway, followed by a re-sync, deletes nothing. The manifest is unchanged until the atomic write.
  - A POSIX subdirectory whose listing throws deletes nothing in SAF.
  - An unlistable root aborts the sync with no writes and sets `lastSyncError`.
  - A POSIX-only change recorded against the manifest, followed by a reopen, is copied to SAF and is not overwritten.
  - Identical unmanifested files on both sides (same size and sha256) are recorded with no conflict copy.
  - A SAF provider with null mtime detects a same-size edit through the stored sha256.
  - Saving one file syncs only that file. A SAF copy changed since the manifest is kept, and the buffer is saved as a conflict copy.
  - The POSIX-scoped sync pushes a file created in POSIX without listing SAF.
- **Verification:**
  - On device, the explorer for `demo` shows exactly `main.py`, `package.json`, `README.md` and `src/`.
  - `adb shell run-as com.brcode.app ls files/workspaces/<id>` matches.
  - An edit saved on device appears in the Files app.
  - Opening a second folder leaves the first workspace directory untouched.

### U3. Hot exit, Back handling and persisted settings

- **Goal:** Never lose edits, and restore the session on relaunch.
- **Requirements:** R2, R21 (persistence seam).
- **Dependencies:** U2.
- **Files:** `src/ui/EditorShell.tsx`, `src/ui/useEditorTabs.ts` (new), `src/host/hotExit.ts` (new), `src/ui/MonacoEditor.tsx`, `src/ui/monaco/protocol.ts`, `src/core/configuration.ts`, `src/host/index.ts`, `specs/NativeBRCoreFS.ts`, `NativeBRCoreFSModule.kt`, `specs/NativeBRCoreApp.ts`, `android/app/src/main/java/com/brcode/app/NativeBRCoreAppModule.kt`, `src/host/__tests__/hotExit.test.ts`, `src/host/__tests__/configuration.test.ts`.
- **Approach:**
  1. Move tabs and buffer state out of `EditorShell` into `useEditorTabs`.
  2. The WebView streams debounced `text` for dirty models through the additive C-EDITOR message `{type:'bufferText', uri, text, versionId}`.
  3. `hotExit.ts` persists `{tabs, activeUri, dirty: {uri: {text, baseSize, baseMtime}}}` per KTD11.
  4. Back order: close the overlay, then the drawer, then a transient diff tab, then the panel. Otherwise call `moveTaskToBack` through a small `NativeBRCoreApp` method instead of finishing. Buffers are already persisted, so no prompt is needed.
  5. On boot, restore tabs and dirty text, and mark those tabs dirty. If the base file changed, show the KTD11 banner.
  6. Wire `registerConfiguration({fs})` to a posix `ConfigFs` backed by the new native `readPosix`/`writePosix` methods.
- **Patterns to follow:** the `ConfigFs` adapter seam in `src/core/configuration.ts`, and the zustand store in `src/services/workspaceStore.ts`.
- **Test scenarios:**
  - Dirty text for two tabs is written to the hot-exit file and restored, in order, with dirty flags. Covers R2.
  - A buffer saved after a hot-exit write is cleared from the dirty map on the next write.
  - A corrupt hot-exit file is ignored, and boot continues with no tabs.
  - `updateConfiguration('editor.fontSize', 18)` survives a service teardown and re-boot through the posix `ConfigFs`.
  - Back with the palette open closes only the palette.
  - A restored dirty tab whose file changed on disk shows the banner. Save is blocked until the user picks "Keep my edits" or "Reload from disk".
  - `bufferText` `versionId` increases on every change.
- **Verification:** On device, type into a file, press Back, kill the app from Recents and relaunch. The tab is back and dirty, with the typed text.

### U4. Editor touch, IME and welcome state

- **Goal:** Native caret placement and selection with a working soft keyboard.
- **Requirements:** R5, R8.
- **Dependencies:** U1.
- **Files:** `scripts/copy-monaco.js`, `src/ui/MonacoEditor.tsx`, `src/ui/EmptyWorkspace.tsx` or a new `src/ui/WelcomeEditor.tsx`, `src/ui/monaco/__tests__/protocol.test.ts`.
- **Approach:**
  1. Run the KTD12 device spike. It decides between deleting the full-size overlay CSS and narrowing it to `pointer-events:none` with tap-to-focus at the caret.
  2. Keep focus on tap without changing position.
  3. When no file is loaded, unmount Monaco and render a welcome view: open file, quick open, recent files. This replaces the editable empty model.
  4. Edit only the script. The assets directory is generated and not tracked.
- **Execution note:** Use device-first verification. Iterate with `adb shell input tap` plus a screenshot.
- **Test scenarios:**
  - The generated HTML contains no full-size `textarea.inputarea` rule that receives pointer events.
  - The `load` message after the welcome state mounts the editor with the file text.
- **Verification:** On device, tapping line 5 column 10 puts the caret there. Gboard typing, autocorrect and backspace insert at it. Long-press selects a word. No input is possible with no file open.

### U5. Workbench layout fixes

- **Goal:** Overlays, panel and keyboard behave on a phone.
- **Requirements:** R9, R10, R12.
- **Dependencies:** U1.
- **Files:** `App.tsx`, `src/ui/EditorShell.tsx`, `src/ui/layout.ts`, `src/ui/overlays/Palette.tsx` (extracted), `src/ui/overlays/Drawer.tsx` (extracted), `src/ui/panelHost.tsx`, `src/ui/monaco/protocol.ts`, `scripts/copy-monaco.js`, `src/ui/__tests__/layout.test.ts`.
- **Approach:**
  1. Track keyboard height with a `useKeyboardInset` hook (KTD14) and pad the root by it.
  2. Every `Modal` content reads safe-area insets itself.
  3. The palette list goes inside a `ScrollView`, like Quick Open.
  4. In portrait, the drawer stops above the activity bar so activity switching stays reachable.
  5. Toasts render below the title bar.
  6. Panel tabs use a horizontal `ScrollView`.
  7. While the keyboard is visible, clamp the panel per KTD14, and send `revealCaret` after each resize.
  8. The title shows `folder › file`, with the file name truncated in the middle and a dirty dot.
- **Patterns to follow:** the Quick Open `ScrollView` (`EditorShell.tsx` ~1716). Clamping in `src/ui/layout.ts`.
- **Test scenarios:**
  - `clampPanelHeight` keeps the height within 80 px and 50% of the window, on both small and tall windows.
  - With the keyboard shown, `clampPanelHeight` leaves at least 120 dp of editor plus the extra-keys row.
  - The layout bottom padding equals the keyboard height while it is shown and 0 after hide.
  - `titleFor(workspace, activeFile)` renders `demo › index.ts`, and just `demo` with no file.
- **Verification:** On device, with the terminal input focused the keyboard sits below the input. With the editor focused, the caret stays visible above the keyboard. The palette list scrolls inside its card. With the drawer open, an activity-bar tap switches activity.

### U6. Codicon icons, explorer polish and new-folder fix

- **Goal:** IDE-grade icons, and folder creation that works.
- **Requirements:** R11, R13.
- **Dependencies:** U5.
- **Files:** `src/ui/icons.ts` (new name→codepoint map), `src/ui/Icon.tsx` (new), `scripts/copy-monaco.js` (copy the font into `assets/fonts`), `src/ui/EditorShell.tsx`, `src/ui/FileTree.tsx`, `NOTICE.txt`, `src/ui/__tests__/FileTree.test.tsx`.
- **Approach:**
  1. Use the codicon font via `fontFamily: 'codicon'` per KTD13.
  2. Activity bar: `files`, `search`, `source-control`, `debug-alt`, `extensions`. Title bar: `menu`, `play`, `terminal`, `kebab-vertical`. Explorer: `new-file`, `new-folder`, `collapse-all`, `refresh`, `chevron-right`/`chevron-down`, `folder`/`folder-opened`/`file`.
  3. Explorer header actions get accessibility labels.
  4. Activity-bar states:
     - 24 dp glyphs inside 48 dp targets.
     - The selected item uses the accent color, a 2 dp top indicator and `accessibilityState={{selected}}`. Unselected items use the muted foreground.
     - `source-control` shows a change-count badge.
  5. New-folder: reproduce on device with logcat first. Then fix the root cause in the create path, from the UI name prompt kind through to the Kotlin `createDirectory` result check.
- **Test scenarios:**
  - `Icon` renders the codepoint for `source-control` (`0xea68`).
  - The FileTree directory row renders a `folder` icon and a chevron. A file row renders a `file` icon.
  - The new-folder name prompt calls `mkdir` with the typed name, not `create`.
  - The selected activity item reports `accessibilityState.selected`. The SCM badge shows the change count, and hides at 0.
- **Verification:** On device, no emoji remain in the chrome. New folder `pkg` appears as an expandable directory, and in the Files app it is a folder.

### U7. Extra-keys row

- **Goal:** Coding keys above the soft keyboard.
- **Requirements:** R6.
- **Dependencies:** U4, U5.
- **Files:** `src/ui/ExtraKeys.tsx` (new), `src/ui/monaco/protocol.ts`, `scripts/copy-monaco.js`, `src/ui/monaco/__tests__/protocol.test.ts`, `src/ui/__tests__/ExtraKeys.test.tsx`.
- **Approach:**
  1. Show a horizontally scrollable row while the keyboard is visible: Esc, Tab, ←, ↑, ↓, →, `{ } ( ) [ ] < > ; : " ' = / \ | & _ -`. Each key has an accessibility label. The row takes a `mode` prop so U9 can add terminal keys.
  2. Add the C-EDITOR message `{type:'key', key}`. The WebView maps it to Monaco `trigger('keyboard', 'type' | cursor commands)`.
- **Test scenarios:**
  - `key: 'Tab'` produces a `type` trigger with a tab or indent. `ArrowLeft` produces `cursorLeft`.
  - Unknown key names are ignored, which keeps C-EDITOR forward compatible.
- **Verification:** On device, Tab indents at the caret and the arrows move the caret.

### U8. Executables from nativeLibraryDir

- **Goal:** Node runs on device.
- **Requirements:** R14.
- **Dependencies:** U1.
- **Files:** `android/app/build.gradle`, `scripts/fetch-android-node.js`, `android/app/src/main/java/com/brcode/app/NativeBRCoreProcModule.kt`, `src/core/extHost.ts`, `.gitignore`, `src/host/__tests__/extHost.test.ts`.
- **Approach:**
  1. The fetch script writes `android/app/src/main/jniLibs/<abi>/libnode.so` and verifies sha256.
  2. Set `packaging.jniLibs.useLegacyPackaging = true`.
  3. Kotlin builds the `filesDir/bin` symlink farm per KTD3 at module init. `which('node')` resolves there.
  4. Fix `extractAsset` so assets refresh when `versionCode` changes.
  5. Decode UTF-8 with a carry buffer in the Proc reader.
  6. Add the line carry to `extHost.ts` `nativeSpawn`.
  7. Apply the KTD3 ELF checks in the fetch script: fail on `libc++_shared.so` in `NEEDED`, warn on 4 KB alignment for upstream Node.
- **Execution note:** Prove it with `node -e "console.log(process.version)"` on device before touching anything else.
- **Test scenarios:**
  - A JSON line split across two reads is delivered once, intact.
  - A multibyte UTF-8 character split across a chunk boundary decodes correctly. Kotlin reader logic is extracted into a pure function where testable, otherwise checked on device.
  - `which('node')` returns the `filesDir/bin/node` path.
  - The symlink farm is rebuilt when the stored `nativeLibraryDir` differs from the current one.
- **Verification:** On device, logcat shows no `execute_no_trans` denial. The extension-host status reaches `ready` with the current shim. `node -v` works through Proc.

### U9. Real PTY and line-mode terminal

- **Goal:** An interactive shell in the workspace.
- **Requirements:** R15.
- **Dependencies:** U8.
- **Files:** `android/app/src/main/jni/pty.cpp` (new), `android/app/src/main/jni/CMakeLists.txt`, `android/app/src/main/java/com/brcode/app/NativeBRCorePtyModule.kt`, `android/app/src/main/java/com/brcode/app/SessionService.kt` (new), `android/app/src/main/AndroidManifest.xml`, `specs/NativeBRCorePty.ts`, `src/host/pty.ts`, `src/ui/terminal.ts`, `src/ui/TerminalView.tsx` (extracted), `src/ui/ExtraKeys.tsx`, `src/host/mirror.ts`, `NOTICE.txt`, `src/host/__tests__/pty.test.ts`, `src/ui/__tests__/terminal.test.ts`.
- **Approach:**
  1. Implement JNI `spawn`, `resize` and `waitFor` per KTD5. The child unblocks signals, calls `setsid`, closes inherited fds, then `clearenv` and `execvp`.
  2. Kotlin owns a waiter thread per session and reports `{type:'exit', code}` through `read`.
  3. `resize` calls `TIOCSWINSZ`. Cols and rows come from the measured view.
  4. The env from KTD5 is built in the host from `appDirs`.
  5. Write a default `filesDir/etc/mkshrc` with a prompt showing the cwd basename and the KTD5 OSC command-end marker. Each marker runs the POSIX-scoped sync.
  6. The renderer and input model follow KTD6. In terminal mode the extra-keys row adds a sticky `Ctrl`, `^C`, `^D`, and arrows as escape sequences.
  7. Add `SessionService`, a `specialUse` foreground service. The manifest declares it with `FOREGROUND_SERVICE` and `FOREGROUND_SERVICE_SPECIAL_USE` permissions and the `PROPERTY_SPECIAL_USE_FGS_SUBTYPE` property. It starts with the first PTY, sidecar or debug session and stops when the last one ends. Its notification reads "BRcode sessions running".
- **Test scenarios:**
  - The ANSI stripper removes SGR and cursor sequences, keeps text, and applies `\r` overwrite and `\b`.
  - The scrollback buffer caps at 5000 lines and drops the oldest.
  - An exit event marks the session exited with its code.
  - The host env contains `PATH` starting with `filesDir/bin`, plus `HOME`, `TMPDIR` and `LD_LIBRARY_PATH`.
  - The renderer strips the OSC 633 marker and fires one `commandEnd` per marker.
  - In terminal mode, `ArrowUp` writes `\x1b[A`, `^C` writes `\x03`, and `Ctrl`+`d` writes `\x04`.
  - Auto-scroll pauses while scrolled up and resumes at the bottom.
- **Verification:**
  - On device, `pwd` prints the workspace dir.
  - `node -e "console.log(1+1)"` prints `2`.
  - `sleep 100` followed by Ctrl-C returns to the prompt.
  - `exit 3` shows exit code 3.
  - Rotating the device resizes the PTY: `stty size` changes.
  - Backgrounding the app during `sleep 60` and returning finds the session alive. The foreground notification shows while it runs.
  - `echo x > new.txt` makes `new.txt` appear in the Files app without exiting the shell.

### U10. Run active file and tasks on the PTY

- **Goal:** The Run button executes code.
- **Requirements:** R16.
- **Dependencies:** U9, U2.
- **Files:** `src/host/run.ts`, `src/host/tasks.ts`, `src/ui/EditorShell.tsx`, `src/host/__tests__/run.test.ts`, `src/host/__tests__/tasks.test.ts`.
- **Approach:**
  1. Run saves the active file. The save writes it to POSIX and then to SAF per KTD4, so Node reads the saved content.
  2. Then it writes `node <relative path>` into a "Run" terminal session and opens the panel without covering the editor. Node 24 strips TS types natively for `.ts`.
  3. Unsupported extensions show a message naming the supported types. Debug reuses this message.
  4. `tasks.json` shell tasks run in a PTY session.
  5. The POSIX-scoped sync (KTD4) runs on exit.
- **Test scenarios:**
  - Run on `src/index.ts` writes `node src/index.ts\n` to the PTY with cwd = `posixRoot`.
  - Run on `main.py` returns an unsupported-file message and spawns nothing.
  - On exit, a task triggers the POSIX-scoped mirror sync (KTD4).
- **Verification:** On device, Run on `demo/src/index.ts` prints `Hello Ana, you are 30` in the panel.

### U11. git build, packaging and env

- **Goal:** A working `git` binary on device.
- **Requirements:** R18.
- **Dependencies:** U8.
- **Files:** `scripts/build-android-git.sh` (new), `scripts/fetch-android-git.js` (new), `package.json` (`preandroid`), `android/app/src/main/java/com/brcode/app/NativeBRCoreProcModule.kt`, `src/host/gitEnv.ts` (new), `src/host/pty.ts`, `NOTICE.txt`, `.github/workflows/ci.yml`, `src/host/__tests__/gitEnv.test.ts`, `src/host/__tests__/pty.test.ts`.
- **Approach:**
  1. The build script cross-compiles git with NDK r27 for arm64-v8a and x86_64, using `SHELL_PATH=/system/bin/sh NO_PERL NO_PYTHON NO_TCLTK NO_GETTEXT` plus `NO_CURL NO_OPENSSL`, static zlib and expat, and `-z max-page-size=16384`. Output: `libgit.so`.
  2. Publish the artifacts to a GitHub release on this repo. The fetch script pins tag and sha256.
  3. Kotlin adds the `git` symlink and the `git-core` farm (`git-upload-pack`, `git-receive-pack`, `git-upload-archive` pointing to `libgit.so`).
  4. `gitEnv.ts` builds the KTD7 env. `pty.ts` merges it into the session env.
  5. The fetch script fails if the artifact is not 16 KB-aligned (KTD3).
  6. If the Docker toolchain is not available locally, the artifact is built in a CI workflow and fetched by tag. The plan does not block on a local Docker install.
- **Execution note:** Mostly packaging. Prove it on device with `git --version` and `git init && git commit` in the terminal.
- **Test scenarios:**
  - `gitEnv(appDirs)` sets `GIT_EXEC_PATH`, `GIT_CONFIG_NOSYSTEM=1`, `GIT_TEMPLATE_DIR`, `GIT_PAGER=cat` and `HOME`.
  - The PTY session env includes every `gitEnv` variable.
  - The fetch script rejects an artifact whose sha256 does not match.
- **Verification:** On device, `git init`, `git add .` and `git -c user.name=a -c user.email=a@b commit -m x` succeed in the terminal. `git log --oneline` shows the commit.

### U12. SCM view: stage, commit, diff, log

- **Goal:** Commit from the UI.
- **Requirements:** R17.
- **Dependencies:** U11, U2.
- **Files:** `src/host/scm.ts`, `src/ui/ScmView.tsx` (extracted from `EditorShell.tsx`), `src/ui/monaco/protocol.ts`, `scripts/copy-monaco.js`, `src/ui/useEditorTabs.ts`, `src/host/__tests__/scm.test.ts`, `src/ui/__tests__/scm.test.tsx`.
- **Approach:**
  1. `scm.ts` runs `git status --porcelain=v2 --branch`. It adds `stage(uris)`, `unstage(uris)`, `discard(uris)`, `commit(message)`, `diff(uri)` (HEAD content via `git show HEAD:<path>`) and `log(n)`.
  2. If `user.name`/`user.email` are missing, prompt once and write them to the workspace config.
  3. Diff opens as the C-EDITOR message `{type:'diff', uri, original, modified}`, rendered by Monaco `createDiffEditor` with `renderSideBySide: false`. It opens as a transient tab, `<file> (Diff)`, and Back closes it (U3).
  4. The POSIX-scoped sync (KTD4) runs after each mutating operation.
  5. Discard asks for confirmation first. The modal names the files, says "This cannot be undone", and uses a destructive-styled button. No git call runs before the user confirms.
  6. View states:
     - `NO_REPO`: a message and an "Initialize Repository" button, which runs `git init`.
     - Clean tree: a message, with the log still visible.
     - Loading: an indicator while status or commit runs, with the commit button disabled.
     - Git error: a short message and a retry action.
     - After a commit: a success toast.
- **Patterns to follow:** the existing `ScmStateDTO` mapping in `src/host/scm.ts`.
- **Test scenarios:**
  - Porcelain v2 with branch header, ahead/behind, and staged plus unstaged entries maps to `ScmStateDTO` with the correct statuses.
  - `commit('')` is rejected before git runs.
  - With missing identity, `commit` returns a typed `NEEDS_IDENTITY` error.
  - The diff message for an untracked file, or on an unborn HEAD, has an empty `original`.
  - "not a git repository" maps to `NO_REPO`, and Initialize runs `git init`.
  - `discard` makes no git call until the confirmation resolves. Cancel leaves the file unchanged.
  - Integration: against a real temp repo, using desktop `git` in Jest via `child_process`, stage, commit and log return the new commit subject.
- **Verification:** On device, edit `README.md`, stage it in the SCM view, commit "docs", and the log shows "docs". The `.git` directory exists in the SAF folder.

### U13. Vendor Extension Host build and sidecar handshake

- **Goal:** The vendor `extensionHostProcess` boots under Node with the real protocol.
- **Requirements:** R19.
- **Dependencies:** U8.
- **Files:** `scripts/build-eh.js` (new), `scripts/eh-shims/` (new: spdlog, watcher stubs), `src/sidecar/main.ts` (new), `src/sidecar/protocol.ts` (new), `src/sidecar/mainThread/stubs.ts` (new), `NOTICE.txt`, `src/sidecar/__tests__/handshake.test.ts` (new), `src/core/extHost.ts`, `scripts/copy-eh-bootstrap.js` (replaced by the build output copy), `package.json`, `jest.config.js`.
- **Approach:**
  1. `build-eh.js` runs `npm ci` in `vendor/vscode` with `ELECTRON_SKIP_BINARY_DOWNLOAD=1`, then the server bundle (`build/next/index.ts bundle --target server`).
  2. It assembles the reh layout into `android/app/src/main/assets/eh/`: `product.json`, `package.json`, `out/`, and only the `node_modules` the bundles import. Native addons get the KTD8 JS shims, including a JS file logger in place of `@vscode/spdlog`. The build fails on any remaining `.node` file.
  3. It esbuild-bundles `src/sidecar/main.ts` against vendor source into `assets/eh/sidecar.js`.
  4. The sidecar runs the handshake in five steps:
     - Fork `bootstrap-fork.js` with `VSCODE_ESM_ENTRYPOINT=vs/workbench/api/node/extensionHostProcess`, `VSCODE_EXTHOST_IPC_HOOK=<socket>` and `VSCODE_HANDLES_UNCAUGHT_ERRORS=true`.
     - Accept the Ready message and send `IExtensionHostInitData` with no `commit` and `parentPid: 0`.
     - Wait for Initialized.
     - Call `$initializeConfiguration` and `$initializeWorkspace`.
     - Answer the stub customers listed in research: storage, extension service, logger, console, telemetry, errors, workspace `$checkExists`.
  5. Keep the socket path under 108 bytes by using `filesDir/s/<short-id>`.
  6. Hermes `extHost.ts` spawns `node sidecar.js` and keeps the NDJSON channel. `ExtHostStatusDTO` is unchanged.
- **Execution note:** Start test-first. A desktop Node integration test (real child processes) activates the fixture extension in `src/host/__tests__/fixtures` before any device work.
- **Test scenarios:**
  - Integration: the sidecar boots the vendor host on desktop Node and `ExtHostStatusDTO.state` becomes `ready`.
  - Integration: the fixture extension with `activationEvents: ['*']` activates, and its `vscode.commands.registerCommand` shows up in the sidecar command registry.
  - A missing `assets/eh` directory gives state `crashed` with a `lastError` naming the path.
  - A sidecar crash moves the state to `crashed`, and Hermes restarts it at most 3 times. After that, the UI shows "Extension host stopped" with a Restart action.
  - Integration against the shimmed Android layout: the host boots with no native addon loaded.
  - `build-eh.js` fails when a `.node` file is present in the output.
- **Verification:** On device, the logcat sidecar line reports `ready` and the fixture command runs from the palette.

### U14. Language features, documents, diagnostics and output

- **Goal:** Extensions provide editor features.
- **Requirements:** R7, R20.
- **Dependencies:** U13.
- **Files:** `src/sidecar/mainThread/documents.ts`, `src/sidecar/mainThread/languageFeatures.ts`, `src/sidecar/mainThread/diagnostics.ts`, `src/sidecar/mainThread/output.ts`, `src/sidecar/mainThread/commands.ts`, `src/host/languageFeatures.ts`, `src/host/markers.ts`, `src/host/output.ts`, `scripts/copy-monaco.js`, `src/sidecar/__tests__/languageFeatures.test.ts`, `src/host/__tests__/languageFeatures.test.ts`.
- **Approach:**
  1. The sidecar sends `$acceptDocumentsAndEditorsDelta` on open and close, and `$acceptModelChanged` from the U3 `bufferText` stream, using the KTD9 versioned flush.
  2. It records `$register*Support` handles with selectors, scored with vendor `languageSelector.score`.
  3. It exposes NDJSON `completion`, `hover` and `definition` calls, which go through `$provide*`.
  4. It forwards `$changeMany` diagnostics to Hermes. Output channels follow KTD8: the sidecar records the file on `$register`, tails it on `$update`, and forwards the new text.
  5. The WebView registers one Monaco provider per language that merges worker results with Extension Host results (KTD9).
- **Test scenarios:**
  - Integration: a fixture extension's completion provider for `plaintext` returns an item for a `.txt` document opened through the sidecar.
  - Integration: a fixture `createDiagnosticCollection().set` reaches Hermes as `MarkerDTO` with the correct line and severity.
  - Integration: a fixture `createOutputChannel('X').appendLine('hi')` produces an Output channel `X` containing `hi`.
  - A provider that throws returns an empty result, not a hang. The 2 s cap stays.
  - A completion request sent right after typing `.` sees document text that contains the `.`, at the request's `versionId`.
  - The output-channel test runs against the shimmed Android layout, not only desktop addons.
- **Verification:** On device, a sideloaded fixture `.vsix` provides completions in a `.txt` file, and its diagnostics appear in Problems.

### U15. Extensions: install, persist, activate; delete the shim

- **Goal:** Real extension lifecycle.
- **Requirements:** R19, R21.
- **Dependencies:** U14, U3.
- **Files:** `src/host/extensions.ts`, `src/sidecar/extensions.ts` (new), `src/host/vsix-unpack.js`, `src/host/eh-bootstrap.js` (delete), `src/host/snippets.ts`, `src/host/languageFeatures.ts`, `src/ui/ExtensionsView.tsx` (extracted), `src/host/__tests__/snippets.test.ts`, `src/host/__tests__/extensions.test.ts`, `src/sidecar/__tests__/extensions.test.ts`.
- **Approach:**
  1. Unpack the `.vsix` into `filesDir/extensions` with the existing unpacker under the real Node.
  2. Compute implicit activation events and apply NLS substitution with the vendor helpers in the sidecar.
  3. Send `$deltaExtensions` with no restart.
  4. The extension registry and enablement persist in `filesDir/user/extensions.json` through the U3 `ConfigFs`.
  5. Delete `eh-bootstrap.js` and its fixture-only RPC names.
  6. The host snippet loader reads `contributes.snippets` (path and language) from enabled extension manifests. It filters by the active document language and parses them with the existing `parseSnippetFile`.
  7. Extensions view:
     - An "Install from VSIX…" button opens the system document picker.
     - Each extension row has enable/disable and uninstall actions.
     - An install shows a progress indicator. A typed error shows as an inline banner.
- **Test scenarios:**
  - Installing the fixture `.vsix` lists it with `enablement: 'enabled'`, and it survives a services re-boot.
  - A disabled extension is excluded from `$deltaExtensions` and its commands disappear.
  - A corrupt `.vsix` is rejected with a typed error and leaves no partial directory.
  - A manifest with `%displayName%` resolves from `package.nls.json`.
  - Snippets contributed by an enabled extension for `python` complete in a `.py` document. They are absent once the extension is disabled.
  - Uninstall removes the extension directory and its registry entry.
- **Verification:** On device, install a real Open VSX `.vsix` (a declarative grammar/snippet extension such as a Python snippets pack) from Downloads. It activates, and its snippets complete in `main.py`.

### U16. Real Node debugging via js-debug

- **Goal:** Breakpoint debugging of the active JS/TS file.
- **Requirements:** R22.
- **Dependencies:** U13.
- **Files:** `scripts/fetch-js-debug.js` (new), `src/sidecar/dap.ts` (new), `src/host/debug.ts`, `src/ui/DebugView.tsx` (extracted), `src/sidecar/__tests__/dap.test.ts`, `src/host/__tests__/debug.test.ts`.
- **Approach:**
  1. Fetch the vscode-js-debug `js-debug-dap` release tarball with a sha256 pin into `assets/eh/js-debug`.
  2. The sidecar starts `dapDebugServer.js` on a localhost port.
  3. The DAP client sends `initialize` (with `supportsStartDebuggingRequest`), then `launch {type:'pwa-node', program, cwd: posixRoot, console:'internalConsole', runtimeExecutable: filesDir/bin/node}`, then `setBreakpoints` from C-EDITOR, then `configurationDone`.
  4. It handles `startDebugging` by opening the child session.
  5. A `stopped` event becomes `DebugStoppedDTO` through `stackTrace`, `scopes` and `variables` for the top frame.
  6. Continue, next and disconnect map to the UI controls.
  7. Debug console output goes to the panel.
  8. Delete the fixture `debugLaunch`.
  9. Debug view states:
     - Unsupported file: the Run message.
     - Launching, running, paused and terminated (with exit code).
     - When paused, the stop line is highlighted and revealed above the keyboard inset, and the top-frame variables show as an expandable list.
- **Execution note:** Prove it first with a desktop integration test against a real `node` debuggee.
- **Test scenarios:**
  - Integration: a breakpoint on line 3 of a fixture script yields `DebugStoppedDTO.line === 3` and a top-frame variable `u`.
  - Integration: `continue` runs to exit and emits a terminated state.
  - A launch of a missing file emits a typed error, with no stopped event.
  - A breakpoint toggle while running sends an updated `setBreakpoints`.
  - Debug on `main.py` shows the unsupported-file message and launches nothing.
- **Verification:** On device, set a breakpoint in `demo/src/index.ts` line 3 and press Debug. The editor highlights line 3, the variables show `u`, and Continue finishes with output in the panel.

### U17. Honest status, docs and fake removal

- **Goal:** Documentation and the UI tell the truth.
- **Requirements:** R25.
- **Dependencies:** U1–U16.
- **Files:** `docs/plans/BRcode_e2e/progress.md`, `docs/ARCHITECTURE.md`, `docs/TDD-ADDENDUM-2026.md` (new), `copilot-instructions.md`, `docs/plans/BRcode_e2e/master-plan.md`, `README.md`, `CLAUDE.md`, `src/host/testing.ts`, `src/host/webview.ts`, `scripts/device-smoke.sh` (new).
- **Approach:**
  1. Remove the label-based test-result heuristic and the local-queue webview `postMessage`. The Testing tab and webview open report "not yet supported".
  2. Rewrite `progress.md` with per-gate emulator receipts (KTD16), and mark G-WV and G-TEST deferred.
  3. Update every doc to match the shipped system: README (roadmap, setup), `docs/ARCHITECTURE.md` (runtimes, process topology, mirror policy), `CLAUDE.md`, `copilot-instructions.md` (drop the stale Expo-module and `src/services` guidance), and `docs/plans/BRcode_e2e/master-plan.md` ceilings.
  4. Write `docs/TDD-ADDENDUM-2026.md`. It covers the two-runtime architecture, the platform constraints (W^X, SAF mirror, phantom processes, 16 KB pages), bundle-time injection over patch-package, the vendor bump cadence gated by an Extension Host handshake test, the distribution channel decision, the third-party license list, an extension threat model and iOS implications. The PDF stays unchanged.
  5. Extend `scripts/device-smoke.sh` (from U1) with the full Phase D journey.
- **Test scenarios:**
  - The Testing service returns an unavailable state with no fake pass/fail.
  - The webview service no longer reports success for a `postMessage` without a sidecar route.
- **Verification:** `progress.md` contains no `done` gate without a dated emulator receipt. `device-smoke.sh` exits 0 on `brcode34`.

---

## System-Wide Impact

- **User data:** U2 changes the sync model on user folders. That is the highest-risk change, so it ships test-first with conflict copies and no deletes outside the manifest.
- **APK size:** Node (~118 MB uncompressed, already shipped), git (~15–25 MB), the vendor Extension Host bundle and runtime modules, and js-debug. Watch the size per phase. Split APKs per ABI are acceptable.
- **Process budget:** sidecar, Extension Host, debuggee and PTY shell children count toward Android 12+'s phantom-process limit. The U9 `SessionService` foreground service keeps them alive.
- **Licensing:** git (GPLv2, source offer), Termux `termux.c` (Apache-2.0), codicons (CC-BY-4.0), js-debug (MIT), and the vendor Extension Host runtime modules (MIT). All go in NOTICE.
- **CI:** `assembleDebug` needs the fetched artifacts (Node, git, js-debug, the Extension Host bundle). Cache them by version key.

## Risks & Dependencies

| Risk | Mitigation |
|---|---|
| The fetched Node needs `libc++_shared.so` that conflicts with RN's | U8 fails on it via `readelf -d`. Review found only libc/libm/libdl/liblog. Fallback is an NDK build with static libc++. |
| Upstream Node is 4 KB-aligned, so it fails on 16 KB-page devices | Documented in R14 and Deferred. U8 warns. A 16 KB Node build is follow-up work. |
| Mirror sync cost on large folders | POSIX-scoped sync after commands; a full SAF listing only on open, resume and Sync Workspace. |
| Removing the inputarea overlay breaks IME on some keyboards | The KTD12 spike runs first. The narrowed overlay is the fallback. |
| The vendor `npm ci` / server bundle fails outside Electron | U13 runs it first, in isolation. If it fails, stop D and report. Phases A–C still ship. |
| A git cross-compile toolchain gap | Local-only build (`NO_CURL NO_OPENSSL`) keeps the dependency set to zlib and expat. CI builds the artifact if local Docker is missing. |
| W^X blocks git hooks and shebang scripts | Documented as out of scope. Run through the interpreter. |
| 16 KB page-size requirement for Play | Warn in the fetch scripts now. Enforce before any Play release. |

---

## Verification Contract

| Gate | Command / action | Applies to |
|---|---|---|
| Types | `npm run typecheck` | every unit |
| Unit and integration | `npm test` (Jest; `src/sidecar/__tests__` spawn real desktop `node`) | every unit |
| Lint | `npm run lint` | every unit |
| Build | `cd android && ./gradlew :app:assembleDebug` with `JAVA_HOME=/opt/homebrew/opt/openjdk@17` | every unit touching native, assets or deps |
| Device smoke | install on AVD `brcode34`, `adb reverse tcp:8081 tcp:8081`, run the unit's Verification steps, check `adb logcat` for `avc: denied` and `ReactNativeJS` errors | every unit (`scripts/device-smoke.sh` from U1, extended per phase) |
| Phase journey | A: open folder, tap-edit, Back, relaunch, save. B: plus terminal `node -v` and Run. C: plus commit. D: plus `.vsix` install and debug stop | end of each phase |

## Definition of Done

- Every unit's Verification passes on `brcode34`, and every Verification Contract gate is green.
- The full journey (open folder, edit with IntelliSense, run a command, commit, debug, install a `.vsix`) works in one session on the emulator. `progress.md` records it with a dated receipt.
- No fake implementations remain behind "done" gates: the debug fixture, the label-based testing result and the shim Extension Host are all removed.
- No user file is deleted or truncated in any mirror test or device run, unless the user deleted it in BRcode (R1).
- Abandoned-attempt code and dead branches from discarded approaches are removed from the diff.
- New files carry the BSL header. NOTICE lists the third-party binaries and fonts.
