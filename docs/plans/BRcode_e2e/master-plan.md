---
title: BRcode end-to-end master plan
type: feat
date: 2026-08-17
origin: TDD - BRcode.pdf
artifact_readiness: implementation-dispatch
product: BRcode
vscode_pin: 1.133.0
app_version: 1.133.0-r1
---

# BRcode E2E Master Plan

This is the dispatch document for building a **full mobile IDE** whose engine is Microsoft VS Code's own source (`vendor/vscode`, MIT), with a React Native shell (BSL 1.1). Leaf plans under `docs/plans/BRcode_e2e/` are high-level on purpose. **This file is the source of truth** for product intent, architecture, wire contracts, wave order, and integration gates.

An implementing agent must: read this file, then execute **one** leaf plan. It must not invent DTOs. If a contract is missing, it updates **this** registry first, then the leaf.

---

## 1. Product intent (from the TDD)

BRcode (*Bus Reinforced development*) exists so a commuting developer on a phone has VS Code-class editing, languages, git, debug, terminal, and extensions — without a laptop and without Electron.

The TDD (`TDD - BRcode.pdf`, 2025-12-29) is still the goal:

| TDD claim | Master-plan decision |
| --- | --- |
| Headless Core + Native Shell | Keep. VS Code is the engine; RN Fabric is the chrome. |
| React Native New Architecture / Fabric + TypeScript | Keep. Current host is RN 0.87 + Hermes. |
| JSI / TurboModules | Keep. Expand the native surface; do not add a second bridge style. |
| Soft fork: `vendor/vscode` submodule, **injection first**, `patches/` second | Keep. Monthly upstream must stay mergeable. |
| InstantiationService replaces Electron implementations at boot | **This is the Core wave.** Today's `HeadlessHost` is a stub; it must become a real service collection. |
| Hybrid version `v{VSCODE}-r{REVISION}` | Keep. Now `1.133.0-r1`. |
| BSL 1.1 on BRcode code; MIT on `vendor/vscode` | Keep. |
| Phase 1 Extension Host PoC | **Re-opened.** Hermes cannot run `child_process`. EH is a **Node sidecar** speaking VS Code's existing RPC. |
| Phase 2 Storage Bridge | **Shipped (SAF).** Must grow a POSIX mirror so git/EH/PTY have a real cwd. |
| Phase 3 Native terminal (ARM64, Termux-like) | **Re-opened.** Today's `sh -c` probe is not the product. |
| Phase 4 Hybrid UI (Monaco WebView + native chrome) | **Partial.** Editor + burger + palette exist. Workbench parts (activity, panel, SCM, debug) do not. |

**Audience:** A1 commuting developer, portrait phone first, often offline. Landscape is supported as a second layout of the same parts, not a second product.

**Success:** A1 opens a folder, edits with IntelliSense, runs a terminal command, commits with git, debugs a program, and installs a VS Code extension — all on Android, all driven by `vendor/vscode` services, all maintainable by pulling upstream.

---

## 2. Non-negotiables

1. **Additive.** Do not rewrite the shipped MVP (SAF folder, Monaco WebView, portrait chrome, tabs, palette, search-in-files). Replace internals behind stable Host APIs; keep user-visible flows working at every wave.
2. **UI never imports `vs/*`.** UI talks `src/host/api` DTOs and command IDs only. Types from `vendor/vscode` stay in Core.
3. **Do not embed the desktop workbench DOM** (`workbench.html`, `workbench.desktop.main.ts` as the UI). Monaco's editor (already in WebView) is the only VS Code visual that runs in Chromium. All other chrome is RN, portrait-first.
4. **Injection over patch.** Register Android implementations on `IInstantiationService`. A `patches/*.patch` is allowed only when a constructor is sealed; the leaf plan must name the file and why.
5. **One VS Code pin.** `vendor/vscode` = 1.133.0 until a Release plan bumps it. App version stays `{pin}-r{n}`.
6. **Portrait is default.** Every UI plan must be usable one-handed, 360–430 dp wide, 44 dp hit targets, VS Code dark tokens (`#1e1e1e`, `#007acc`). Landscape may show a persistent side column; it must not be required.
7. **No Expo, no Flutter, no second editor.** Stack stays RN CLI + Hermes (UI/host) + Node sidecar (EH) + Kotlin/C++ native.
8. **Fail closed on files.** Child-of-tree / child-of-posixRoot checks stay. No `MANAGE_EXTERNAL_STORAGE` as the architecture.
9. **Cursor models only** for agents executing these plans.

---

## 3. Baseline (already shipped — Wave 0)

Do not re-plan this work. Treat it as the substrate.

| Capability | Where | Notes |
| --- | --- | --- |
| Bare RN 0.87 Android host | `android/`, `App.tsx` | iOS tree dormant |
| C++ TurboModule ping | `NativeBRCore` | Architecture string |
| SAF open/list/read/write/create/rename/delete/copy | `NativeBRCoreFS` | `application/octet-stream` create |
| Last-folder resume | SharedPreferences | Folder only, not tabs |
| Monaco in WebView | `scripts/copy-monaco.js`, `src/ui/monaco/protocol.ts` | ITextModel in WebView; IME CSS workaround |
| Portrait chrome | `EditorShell.tsx` | Burger tree, tabs, palette, quick open, find, search-in-files, status bar, `sh -c` probe |
| vscode-shaped file DTO | `src/services/vscode-types.ts` | `FileEntry` only — too narrow for the full IDE |

**Known ceilings (leave as `ponytail:` until the owning plan lands):** SAF is not a POSIX cwd; terminal is not a PTY; no InstantiationService; no Extension Host; language = extension map, not LSP.

---

## 4. Target architecture

```text
+------------------ React Native (Hermes) ------------------+
|  src/ui  (Fabric chrome, portrait workbench)              |
|     ^  Host API DTOs / command IDs only                   |
|  src/host  (thin facade)                                  |
|     ^                                                     |
|  src/core  InstantiationService + workbench services      |
|            (from vendor/vscode, injected Android impls)   |
+--------------------------- JSI ---------------------------+
|  Kotlin/C++  SAF, posix mirror, PTY, clipboard, net       |
+-----------------------------------------------------------+
         | stdio / local socket, VS Code RPC
         v
+------------------ Node sidecar (not Hermes) --------------+
|  vendor/vscode Extension Host                             |
|  extHost.protocol.ts  MainThread <-> ExtHost              |
|  installed extensions (file:// posixRoot/.brcode/ext)     |
+-----------------------------------------------------------+
```

**Runtimes (two, on purpose):**

| Runtime | Role | Why |
| --- | --- | --- |
| Hermes | RN UI + Host kernel (DI, IFileService, commands, config) | Already shipping; JSI; no Node builtins |
| Node sidecar | Extension Host, extension code, most LSP servers that are JS | VS Code EH requires Node (`child_process`, `fs`, `net`, `vm`) |

Do not try to run EH inside Hermes. That path is closed.

**Filesystem (two schemes, one workspace):**

| Scheme | Who uses it | Backing |
| --- | --- | --- |
| `brcode-saf:` | User-facing folder grant, Android DocumentsContract | Persistable tree URI |
| `file:` | EH, git, PTY, debug adapters, extension cwd | App-private POSIX tree (`posixRoot`) |
| `untitled:` | Unsaved buffers | Working copy service |

Default policy: **mirror**. Opening a SAF folder materializes `posixRoot` and keeps it bidirectional. If the grant already has a real path we can `stat` (emulator `/sdcard/...` with permission), policy may be `posix-direct` and skip the copy.

---

## 5. Capability catalog (full VS Code → BRcode)

Everything in `vendor/vscode/src/vs/workbench/contrib` maps to a leaf plan or to **Deferred**. Deferred still has a contract stub so it is not invented later.

| VS Code contrib / service | BRcode surface | Plan | Wave |
| --- | --- | --- | --- |
| instantiation, lifecycle, log | Host kernel | `Core/01-host-kernel.md` | 1 |
| uriIdentity, workspace, workspaces | Workspace identity | `Core/02-uri-workspace.md` | 1 |
| files, textfile, workingCopy, untitled | File service + dirty | `Core/03-file-service.md`, `Workspace/02-working-copy.md` | 1–3 |
| commands, contextkey, keybinding, actions | Command palette already; real command service | `Core/04-commands-context.md` | 1 |
| configuration, storage, state, userDataProfile | settings.json, state DB | `Core/05-configuration-storage.md` | 1 |
| extensions, extensionManagement, rpcProtocol, extHost.protocol | Node sidecar EH | `Core/06-extension-host.md` | 4 |
| files (native), process, clipboard, opener | JSI modules | `Native/01-jsi-surface.md` | 1 |
| Disk FS + SAF | POSIX mirror | `Native/02-saf-posix-mirror.md` | 2 |
| terminal PTY | C++/Kotlin PTY | `Native/03-pty.md` | 5 |
| layout, views, activity, panecomposite | Portrait workbench | `UI/01-portrait-workbench.md` | 2 |
| editor (Monaco), codeEditor | WebView protocol v2 | `UI/02-editor-surface.md` | 2 |
| files explorer, views | Drawer explorer | `UI/03-activity-sidebar.md` | 2 |
| panel, output, markers, terminal view | Bottom sheet | `UI/04-panel.md` | 2 |
| quickinput, quickaccess, commands | Overlays | `UI/05-overlays.md` | 2 |
| editor groups, tabs | Tabs (already) + groups | `Workspace/01-explorer-editors.md` | 3 |
| search, searchEditor | Search view | `Workspace/03-search.md` | 3 |
| language, suggest, hover, definition, codeActions, format, folding, inlayHints, callHierarchy, typeHierarchy | LSP via EH | `Languages/01-language-features.md` | 5 |
| markers, output, problems | Problems / Output | `Languages/02-diagnostics-output.md` | 5 |
| terminal, terminalContrib | Integrated terminal | `Terminal/01-integrated-terminal.md` | 5 |
| git, scm, timeline, localHistory | SCM view | `SCM/01-git.md` | 6 |
| debug, repl | Debug | `Debug/01-debug-session.md` | 6 |
| extensions view, extensionManagement | Install / enable | `Extensions/01-management.md` | 7 |
| contributes, activationEvents | Manifest | `Extensions/02-contributes.md` | 7 |
| webview, webviewPanel, webviewView, customEditor | WebView host | `Webview/01-webview-custom-editor.md` | 7 |
| tasks | Tasks | `Automation/01-tasks.md` | 8 |
| testing | Test explorer | `Automation/02-testing.md` | 8 |
| preferences, themes, snippets, emmet | Settings UI | `Preferences/01-settings-themes.md` | 8 |
| notebooks, interactive, replNotebook | Notebooks | Deferred Wave 9 | 9 |
| mergeEditor, multiDiffEditor | Merge / multi-diff | Deferred Wave 9 | 9 |
| comments | Code comments | Deferred Wave 9 | 9 |
| chat, inlineChat, mcp, agentHost | Copilot/agents | Deferred Wave 10 | 10 |
| remote, tunnel, remoteTunnel | SSH/remote | **Out** (not commute-offline) | — |
| userDataSync | Settings Sync | Deferred Wave 10 | 10 |
| telemetry | Off by default; privacy plan | `Release/01-vendor-and-privacy.md` | 8 |
| iOS shipping | Dormant tree | Out until Android IDE is complete | — |

---

## 6. Contract registry (frozen I/O)

All DTOs are JSON-serializable. Field names are stable. Adding a field is allowed (consumers ignore unknown). Renaming or changing a type is a master-plan edit.

JSON values use `Json = null | boolean | number | string | Json[] | { [k: string]: Json }`.

### C-HOST — Host kernel

**Producer:** `Core/01-host-kernel.md`  
**Consumers:** every later plan

```
HostHandle {
  ready: boolean
  vscodeVersion: string        // "1.133.0"
  revision: string             // "r1"
}

bootHost(): Promise<HostHandle>
disposeHost(): Promise<void>
```

Gate `G-HOST-BOOT`: `bootHost()` resolves with `ready=true` and InstantiationService can `get(ILogService)` and `get(ICommandService)`.

UI calls `bootHost()` once from `App.tsx` instead of today's `boot()` ping-only path. The ping remains as a native health check inside boot.

---

### C-URI — Workspace identity

**Producer:** `Core/02-uri-workspace.md`  
**Consumers:** file, mirror, EH, git, terminal, UI title

```
WorkspaceFolderDTO {
  uri: string                  // canonical URI the Host uses (file: or brcode-saf:)
  name: string
  index: number
}

WorkspaceIdentity {
  id: string                   // stable hash
  folders: WorkspaceFolderDTO[]
  posixRoot: string            // always a file:// path, even when folders are brcode-saf:
  safTreeUri: string | null
  policy: "mirror" | "posix-direct"
}

toFileUri(uri: string): string
toDisplayPath(uri: string): string
```

Rules:

- `posixRoot` is always set after a folder is open. EH, git, PTY cwd = `posixRoot`.
- `safTreeUri` is set when the user picked via SAF.
- `policy: "mirror"` means Native keeps `posixRoot` in sync with the SAF tree.
- Single-folder first. Multi-root is a compatible extension (`folders.length > 1`) but Wave 1–7 may assume `folders.length === 1`.

Gate `G-URI`: opening a folder publishes one `WorkspaceIdentity` and `posixRoot` exists on disk.

---

### C-FILE — File service

**Producer:** `Core/03-file-service.md` + `Native/02-saf-posix-mirror.md`  
**Consumers:** explorer, working copy, search, EH (via MainThreadFileSystem)

```
FileTypeDTO = "file" | "directory" | "unknown"

StatDTO {
  uri: string
  type: FileTypeDTO
  mtime: number                // ms
  ctime: number
  size: number
}

FileEntryDTO {
  uri: string
  name: string
  type: FileTypeDTO
}

ReadResultDTO {
  uri: string
  encoding: "utf8"
  text: string
}

WriteRequestDTO {
  uri: string
  text: string
  encoding: "utf8"
}

FileErrorDTO {
  code: "NOT_FOUND" | "NOT_UTF8" | "OVERSIZE" | "BUSY" | "PERM" | "FOREIGN" | "IO"
  message: string
  uri?: string
}
```

Limits (unchanged from MVP unless a later plan raises them in this registry): UTF-8 only for the text editor; max 2 MiB for Monaco load; binary files are `OVERSIZE`/`NOT_UTF8` and may still be listed.

Core implements VS Code `IFileService` / `IFileSystemProvider` against these operations. UI uses DTOs, not `IFileService`.

Gate `G-FILE`: `stat`/`read`/`write`/`list` round-trip on `posixRoot` and, when `safTreeUri` is set, on the SAF tree (mirror).

---

### C-CMD — Commands and context

**Producer:** `Core/04-commands-context.md`  
**Consumers:** palette, keybindings, menus, extensions (`vscode.commands`)

```
CommandDTO {
  id: string                   // e.g. "workbench.action.files.save"
  title: string
  category?: string
}

executeCommand(id: string, args?: Json[]): Promise<Json | void>

setContext(key: string, value: Json): void
getContext(key: string): Json
```

Palette (`src/ui/commands.ts`) becomes a **view** over `listCommands()` + `executeCommand`. Do not keep a second hardcoded command table after this plan, except for a tiny boot set used before `bootHost()`.

Gate `G-CMD`: `executeCommand("workbench.action.files.save")` saves the active dirty file via C-FILE.

---

### C-CFG — Configuration and storage

**Producer:** `Core/05-configuration-storage.md`  
**Consumers:** editor options, terminal, EH, settings UI

```
ConfigScope = "default" | "user" | "workspace"

getConfiguration(section?: string, scope?: ConfigScope): Json
updateConfiguration(key: string, value: Json, scope: ConfigScope): Promise<void>

storageGet(key: string, scope: "app" | "workspace"): Json | null
storageSet(key: string, value: Json, scope: "app" | "workspace"): Promise<void>
```

User settings file: `{posixRoot}/.brcode/settings.json` (workspace) and app-private `user-settings.json` (user). Defaults come from VS Code `configurationRegistry`.

Gate `G-CFG`: changing `editor.fontSize` via `updateConfiguration` is observed by C-EDITOR within one UI frame.

---

### C-EH — Extension Host sidecar

**Producer:** `Core/06-extension-host.md`  
**Consumers:** languages, debug, extensions, webview, tasks

Transport: **existing** VS Code RPC (`vendor/vscode/src/vs/workbench/services/extensions/common/rpcProtocol.ts` + `vendor/vscode/src/vs/workbench/api/common/extHost.protocol.ts`). Do not invent a second protocol.

```
ExtHostStartDTO {
  posixRoot: string
  execPath: string             // node binary
  quality: "stable"
  extensionsDir: string        // file:// .../.brcode/ext
}

ExtHostState = "stopped" | "starting" | "ready" | "crashed"

ExtHostStatusDTO {
  state: ExtHostState
  protocol: "vscode-ext-host"
  pid?: number
  lastError?: string
}
```

Main thread (Hermes) implements `MainThread*` customers already defined in `extHost.protocol.ts` (file system, commands, window, documents, editors, diagnostics, terminals, debug, webview — each **filled in by the wave that owns that feature**; unimplemented customers must reject with a typed `NotImplemented` so extensions fail clearly).

Gate `G-EH`: sidecar process starts, RPC handshake completes, `ExtHostStatusDTO.state === "ready"`, a no-op built-in extension activates.

---

### C-MIRROR — POSIX mirror

**Producer:** `Native/02-saf-posix-mirror.md`  
**Consumers:** C-FILE, C-EH, C-TERM, C-SCM

```
MirrorStatusDTO {
  policy: "mirror" | "posix-direct"
  posixRoot: string
  safTreeUri: string | null
  dirty: boolean               // local posix ahead of SAF
  lastSyncError?: string
}

syncToSaf(): Promise<void>     // posix -> SAF
syncFromSaf(): Promise<void>   // SAF -> posix
```

Gate `G-MIRROR`: create/edit/delete a file in Monaco; `posixRoot` and SAF listing agree after `syncToSaf()`.

---

### C-EDITOR — Monaco protocol v2

**Producer:** `UI/02-editor-surface.md`  
**Consumers:** languages, debug (breakpoints), search highlight

Extends `src/ui/monaco/protocol.ts`. Additive messages only.

Existing: `load`, `saveRequest`, `saveResult`, `find`, `replace`, `goto`, `wrap`, `font`, `ready`, `dirty`, `text`, `cursor`.

Add (this contract):

```
Host -> Web:  { type: "diagnostics", items: MarkerDTO[] }
Host -> Web:  { type: "completions", items: CompletionDTO[], requestId: number }
Web  -> Host: { type: "complete", requestId: number, position: {line,column} }
Host -> Web:  { type: "breakpoints", lines: number[] }
Web  -> Host: { type: "toggleBreakpoint", line: number }
```

`MarkerDTO { severity: "error"|"warning"|"info"|"hint", line: number, column: number, endLine: number, endColumn: number, message: string, source?: string }`

`CompletionDTO { label: string, kind?: string, insertText: string, detail?: string }`

Gate `G-EDITOR`: load/save/cursor still work; unknown incoming messages are ignored (forward compatible).

---

### C-UI-LAYOUT — Portrait workbench parts

**Producer:** `UI/01-portrait-workbench.md`  
**Consumers:** all UI leaves

```
PartId = "activity" | "sidebar" | "editor" | "panel" | "status" | "title"

LayoutDTO {
  orientation: "portrait" | "landscape"
  sidebarOpen: boolean
  panelOpen: boolean
  panelHeight: number          // px, clamped
  activeActivity: ActivityId
}

ActivityId = "explorer" | "search" | "scm" | "debug" | "extensions"
```

Portrait: editor is full width; activity is a **bottom bar**; sidebar is a **left drawer** (existing burger maps to explorer); panel is a **bottom sheet**.  
Landscape: activity may move to a left rail; sidebar may stay open at ≤ 36% width.

Gate `G-LAYOUT`: with burger closed in portrait, editor width == screen width minus padding; no persistent tree strip.

---

### C-SEARCH

**Producer:** `Workspace/03-search.md`  
**Consumers:** search view, search editor (later)

```
SearchQueryDTO {
  pattern: string
  isRegex: boolean
  isCaseSensitive: boolean
  include?: string
  exclude?: string
  maxResults: number           // default 200, hard cap 10000
}

SearchHitDTO {
  uri: string
  name: string
  line: number
  preview: string
}
```

Replaces the current JS `walkFiles` scan **after** C-FILE exists, by implementing VS Code `ISearchService` (text search on posixRoot). UI keeps the same overlay/view.

Gate `G-SEARCH`: query `foo` returns the same hit the current `searchHits` helper would for that file, plus nested directories up to cap.

---

### C-PTY / C-TERM

**Producer:** `Native/03-pty.md`, `Terminal/01-integrated-terminal.md`

```
PtySpawnDTO {
  cwd: string                  // posixRoot or subdir
  cols: number
  rows: number
  env: { [k: string]: string }
  shell: string                // "/system/bin/sh" then upgraded
}

PtyEvent =
  | { type: "data", bytes: string }      // utf8
  | { type: "exit", code: number }
  | { type: "error", message: string }

TerminalSessionDTO {
  id: string
  title: string
  cwd: string
}
```

Gate `G-PTY`: `echo hi` + newline shows `hi` in the panel; process is not the 8s `sh -c` probe.

---

### C-SCM

**Producer:** `SCM/01-git.md`

```
ScmChangeDTO {
  uri: string
  status: "M" | "A" | "D" | "U" | "?" | "C" | "R"
  staged: boolean          // added U5: index vs working tree; a file can appear in both
}

ScmStateDTO {
  branch: string | null
  ahead: number
  behind: number
  changes: ScmChangeDTO[]
  error?: string
  code?: "NO_REPO" | "NEEDS_IDENTITY" | "UNBORN_HEAD" | "GIT"   // added U5
}
```

Git binary on `PATH` inside the sidecar/PTY environment. VS Code `contrib/git` is the engine; do not write a new git UI protocol.

Gate `G-SCM`: init or open a repo under `posixRoot`; edit a file; `ScmStateDTO.changes` lists it.

---

### C-DEBUG

**Producer:** `Debug/01-debug-session.md`

```
DebugLaunchDTO {
  type: string                 // adapter type
  request: "launch" | "attach"
  program?: string
  cwd: string
}

DebugStoppedDTO {
  threadId: number
  reason: string
  line: number
  column: number
  uri: string
}
```

Uses VS Code debug protocol (`vendor/vscode/src/vs/workbench/contrib/debug/common/debugProtocol.d.ts`) via EH. UI shows stop line through C-EDITOR `breakpoints` / caret.

Gate `G-DEBUG`: launch a fixture program; hit a breakpoint; UI shows `DebugStoppedDTO.line`.

---

### C-EXT

**Producer:** `Extensions/01-management.md`, `Extensions/02-contributes.md`

```
ExtensionId = string           // "publisher.name"

ExtensionDTO {
  id: ExtensionId
  version: string
  name: string
  enablement: "enabled" | "disabled"
  location: string             // file://
}

installExtension(vsixPath: string): Promise<ExtensionDTO>
setEnablement(id: ExtensionId, enablement: "enabled" | "disabled"): Promise<void>
```

Marketplace HTTP can come later; Wave 7 must at least install a local `.vsix` into `extensionsDir`.

Gate `G-EXT`: install a fixture `.vsix`; it appears in the extensions activity; after reload EH activates it.

---

### C-WV — Webview / custom editor

**Producer:** `Webview/01-webview-custom-editor.md`

```
WebviewDTO {
  id: string
  title: string
  html: string                 // already rewritten to local origins
}
```

Second WebView (not Monaco). `file://` or `https://localhost` with asset interceptor. No arbitrary internet without user gesture.

Gate `G-WV`: a fixture extension opens a webview panel; HTML renders; `postMessage` round-trips.

---

### C-TASK / C-TEST

**Producer:** `Automation/01-tasks.md`, `Automation/02-testing.md`

```
TaskDTO { id: string, label: string, type: string, source: string }
TestItemDTO { id: string, label: string, uri?: string, range?: {line:number} }
```

Tasks run in C-TERM. Tests use VS Code testing API via EH.

Gate `G-TASK`: run a `tasks.json` echo task; output appears in panel.  
Gate `G-TEST`: a fixture test extension reports one pass/fail.

---

### C-NATIVE — JSI module inventory

**Producer:** `Native/01-jsi-surface.md`

Existing: `NativeBRCore`, `NativeBRCoreFS`.

Add TurboModules (names frozen):

| Module | Methods (min) |
| --- | --- |
| `NativeBRCoreFS` | keep + `posixRoot()`, `mirrorSync()` |
| `NativeBRCorePty` | `spawn`, `write`, `resize`, `kill` |
| `NativeBRCoreProc` | `which`, `execFile` (for git/node spawn from Kotlin, not for EH) |
| `NativeBRCoreApp` | clipboard, share, openExternal, appDirs |

Gate `G-JSI`: JS can call each module in Jest (mocked) and on emulator (smoke).

---

## 7. Directory map

```
docs/plans/BRcode_e2e/
  master-plan.md                 (this file)
  _plan-template.md
  README.md                      (how to pick a plan)
  Core/                          engine: DI, URI, files, commands, config, EH
  Native/                        JSI, mirror, PTY
  UI/                            portrait workbench, Monaco, drawers, panel, overlays
  Workspace/                     explorer, working copy, search
  Languages/                     LSP features, problems/output
  Terminal/                      integrated terminal
  SCM/                           git
  Debug/                         DAP
  Extensions/                    install + contributes
  Webview/                       webview + custom editors
  Automation/                    tasks + testing
  Preferences/                   settings, themes, keybindings
  Release/                       vendor upgrade, privacy, CI
```

Each leaf is one agent-sized unit. Deepening HOW is the executing agent's job. Changing a contract is not.

---

## 8. Dispatch order (waves)

Execute **in wave order**. Inside a wave, listed plans may run **in parallel** if their Depends-on inside the wave is empty.

### Wave 0 — done

Shipped MVP. No agent.

### Wave 1 — Host kernel (blocks everything)

Parallel after `Core/01` completes:

1. `Core/01-host-kernel.md` **(serial first)**
2. Parallel: `Core/02-uri-workspace.md`, `Core/04-commands-context.md`, `Core/05-configuration-storage.md`, `Native/01-jsi-surface.md`
3. Then: `Core/03-file-service.md` (needs 02 + Native/01)

**Exit:** `G-HOST-BOOT` ∧ `G-URI` ∧ `G-FILE` ∧ `G-CMD` ∧ `G-CFG` ∧ `G-JSI`.

### Wave 2 — POSIX + portrait workbench

Parallel:

- `Native/02-saf-posix-mirror.md`
- `UI/01-portrait-workbench.md`
- `UI/02-editor-surface.md`
- `UI/05-overlays.md` (palette talks C-CMD)

Then: `UI/03-activity-sidebar.md`, `UI/04-panel.md` (need layout).

**Exit:** `G-MIRROR` ∧ `G-LAYOUT` ∧ `G-EDITOR`. Palette still works. SAF save still works.

### Wave 3 — Workspace quality

- `Workspace/01-explorer-editors.md`
- `Workspace/02-working-copy.md`
- `Workspace/03-search.md`

**Exit:** `G-SEARCH`; dirty/save uses C-FILE; tabs use workspace identity.

### Wave 4 — Extension Host (hard gate)

- `Core/06-extension-host.md` only.

**Exit:** `G-EH`. No language/debug/extension UI before this.

### Wave 5 — Languages + terminal

Parallel:

- `Languages/01-language-features.md`
- `Languages/02-diagnostics-output.md`
- `Native/03-pty.md` then `Terminal/01-integrated-terminal.md`

**Exit:** `G-PTY`; diagnostics render in Monaco; hover or completion from a fixture EH extension.

### Wave 6 — Git + debug

Parallel: `SCM/01-git.md`, `Debug/01-debug-session.md`.

**Exit:** `G-SCM` ∧ `G-DEBUG`.

### Wave 7 — Extensions + webview

Parallel: `Extensions/01-management.md`, `Extensions/02-contributes.md`, `Webview/01-webview-custom-editor.md`.

**Exit:** `G-EXT` ∧ `G-WV`.

### Wave 8 — Automation, preferences, release hygiene

Parallel: `Automation/01-tasks.md`, `Automation/02-testing.md`, `Preferences/01-settings-themes.md`, `Release/01-vendor-and-privacy.md`.

**Exit:** `G-TASK` ∧ `G-TEST`; settings UI writes C-CFG.

### Wave 9 — Notebooks, merge, comments (catalog, not this drop's default dispatch)

Plans may be added later under `docs/plans/BRcode_e2e/Notebooks/` without changing Waves 1–8 contracts.

### Wave 10 — Chat / MCP / Settings Sync

Same: additive folder later. Do not block the IDE on AI.

---

## 9. Cross-cutting measurement

| Gate | Wave | Proof |
| --- | --- | --- |
| G-HOST-BOOT | 1 | Jest: service collection boots |
| G-URI | 1 | Jest + emulator: identity after open folder |
| G-FILE | 1 | Jest mocks + emulator read/write |
| G-CMD | 1 | Palette Save still works, routed through command service |
| G-CFG | 1 | settings round-trip |
| G-JSI | 1 | TurboModules callable |
| G-MIRROR | 2 | posix listing == SAF listing |
| G-LAYOUT | 2 | portrait emulator screenshot: full-width editor |
| G-EDITOR | 2 | protocol tests + IME type + save |
| G-SEARCH | 3 | search hit jump |
| G-EH | 4 | sidecar ready log + RPC |
| G-PTY | 5 | interactive echo |
| G-SCM | 6 | git status in SCM view |
| G-DEBUG | 6 | breakpoint stop |
| G-EXT | 7 | vsix install |
| G-WV | 7 | webview postMessage |
| G-TASK | 8 | tasks.json |
| G-TEST | 8 | one test run |

Regression bar for **every** wave: existing emulator path still works — open folder, edit, save, resume last folder, palette dismiss (scrim / Escape / back).

---

## 10. Maintenance model (why this stays easy)

1. **Upstream pull:** `vendor/vscode` bump is `Release/01`. Conflicts belong in `patches/` or in *our* Android implementations under `src/core`, never as silent edits inside vendor.
2. **One command table:** C-CMD. Extensions contribute commands the same way as desktop.
3. **One file world:** IFileService. EH `workspace.fs` is MainThreadFileSystem → C-FILE.
4. **One process boundary:** Hermes ↔ Node RPC. Documented in C-EH. When VS Code changes `extHost.protocol.ts`, that bump is a Release plan, not a UI rewrite.
5. **UI is replaceable:** A future Compose/iOS chrome can consume the same Host API.

---

## 11. Decisions taken on behalf of the project

| ID | Decision | Why |
| --- | --- | --- |
| D1 | Node sidecar for EH, not Hermes | Matches VS Code; Hermes has no `child_process` |
| D2 | SAF + POSIX mirror | Commute-friendly grants + real cwd for git/PTY/EH |
| D3 | Portrait bottom activity + drawer sidebar + bottom-sheet panel | Phone vertical; landscape optional split |
| D4 | Keep Monaco in WebView (ITextModel there) | Already shipping; VS Code editor identity |
| D5 | Git via real `git` binary + `contrib/git` | Do not reimplement git |
| D6 | Marketplace can lag `.vsix` sideload | Offline commute; full marketplace is Wave 7+ HTTP |
| D7 | Remote-SSH out | Conflicts with offline commute; huge native surface |
| D8 | Chat/MCP Wave 10 | Full IDE first |
| D9 | Multi-root after single-folder IDE works | C-URI already allows `folders[]` |
| D10 | iOS after Android IDE complete | TDD + current dormant tree |

---

## 12. How an agent runs a leaf

1. Read this master plan (contracts + wave).
2. Read `_plan-template.md` and the leaf.
3. If the leaf's **Depends on** gates are not green, stop.
4. Implement only that leaf's **Outputs**.
5. Prove **Measurement**.
6. Do not edit other leaves' contracts.
7. Do not commit `docs/` unless the user asked; product code as the leaf lists.

---

## 13. Stop-the-line

Stop the whole program (not just a leaf) if:

- Someone embeds `workbench.desktop.main` as the UI.
- Someone runs EH on Hermes by polyfilling Node.
- Someone takes `MANAGE_EXTERNAL_STORAGE` as the default file model.
- Someone forks `vendor/vscode` in-tree (copy-paste of services into `src/`).
- Portrait editor is no longer full width when the sidebar is closed.
