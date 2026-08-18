---
title: Usable Portrait Workbench - Plan
type: feat
date: 2026-08-18
topic: usable-portrait-workbench
artifact_contract: ce-unified-plan/v1
artifact_readiness: implementation-ready
product_contract_source: ce-brainstorm
execution: code
origin: docs/plans/BRcode_e2e/master-plan.md
---

# Usable Portrait Workbench - Plan

## Goal Capsule

- **Objective:** Make the shipped Android portrait workbench a usable commuting IDE: a real explorer tree with create/collapse chrome, a search activity that searches, run that runs without covering the editor, a builtin workspace terminal, readable activity icons, and editor chrome that matches Monaco.
- **Authority:** This Product Contract. Frozen C-* field names in `docs/plans/BRcode_e2e/master-plan.md` stay frozen. Waves 1–8 Host gates stay shipped. Wave 9, Wave 10, iOS, and Remote SSH are not active scope.
- **Execution:** `code`.
- **Stop if:** Work requires Expo, Flutter, embedding the desktop VS Code workbench, UI imports of `vs/*`, renaming frozen C-* fields, a Termux (or other companion-app) install as a happy-path dependency, or shipping chat/MCP/Settings Sync.
- **Open blockers:** None.
- **Product Contract preservation:** unchanged.
- **Tail:** `ce-work` / LFG.

---

## Product Contract

### Summary

BRcode’s portrait chrome becomes the IDE a commuting programmer can actually use on a phone: nested files with explorer actions, search that returns hits in the search activity, run output in the panel with the editor still visible, a terminal already in the open folder, icons you can read, and one dark workbench look around Monaco.

### Problem Frame

Waves 1–8 shipped Host contracts, but the portrait shell still feels like placeholders glued to Monaco.
Activity glyphs are tiny punctuation.
The search activity is an empty drawer while real search lives in a separate overlay.
The debug activity opens a ~78% sidebar of Start / Continue / Stop that covers the editor, and those controls do not drive a commuting run.
The terminal falls through to a labeled probe that is not the workspace, so it feels like something extra must be installed.
The explorer can expand directories, but it reads as a flat unlabeled list with no new-file, new-folder, or collapse chrome.
Toolbar, tabs, and status still look like a prototype strip next to the editor.

If nothing ships, the commuting loop stays: open folder, fight chrome, abandon Run/Debug/Search activity, maybe use the overlay and the overflow menu.

### Key Decisions

- KD1. **Usable chrome now, not Wave 9.** (session-settled: user-directed — chosen over notebooks/merge/comments: the device pain is explorer, search, run, terminal, icons, and editor look.) Governs R1–R24.
- KD2. **Search activity hosts search.** (session-settled: user-directed — chosen over keeping an empty search drawer plus a working overlay: the empty panel is the bug.) Governs R8, R9, R10.
- KD3. **Run and debug must not steal the editor.** (session-settled: user-directed — chosen over a dedicated lateral debug menu as the run surface: the drawer hides progress and results.) Governs R11, R12, R13, R14, R15.
- KD4. **Terminal is builtin at the open folder.** (session-settled: user-directed — chosen over a companion install or a probe as the product terminal: cwd is the workspace; nothing extra to install.) Governs R16, R17, R18.
- KD5. **Explorer looks and acts like an IDE tree.** (session-settled: user-directed — chosen over overflow-menu-only create and a chevron-only list: hierarchy plus new file, new folder, and collapse on the explorer itself.) Governs R4, R5, R6, R7.
- KD6. **Activity icons must be adequate.** (session-settled: user-directed — chosen over the current small punctuation glyphs: they are too small and not IDE-like.) Governs R1, R2.
- KD7. **Editor chrome must look finished.** (session-settled: user-directed — chosen over shipping the current mismatched bars: the editor is not good looking.) Governs R19, R20, R21.
- KD8. **Commuting Run is the terminal, not fixture DAP.** Governs R11, R12. DAP Start / Continue / Stop stay secondary compact chrome per R13–R15.
- KD9. **Portrait sidebar is a picker.** Opening a file or a search hit closes it so the editor is full width. Governs R7, R10, R15.
- KD10. **No new ActivityId and no C-* field renames.** Additive fields only if planning cannot meet an R without them. Governs R22.

```mermaid
flowchart TB
  activity[Activity bar: readable IDE icons]
  explorer[Explorer drawer: tree plus new file, new folder, collapse]
  search[Search drawer: query, flags, hits]
  editor[Full-width Monaco after pick]
  panel[Panel: Terminal, Output, Debug, Problems]
  debugbar[Compact debug bar: not a 78 percent drawer]
  activity --> explorer
  activity --> search
  explorer -->|open file| editor
  search -->|tap hit| editor
  editor --> panel
  debugbar --> editor
  debugbar --> panel
```

### Actors

- A1. Commuting developer on a portrait Android phone, one-handed, often offline, working in an open workspace folder.

### Requirements

**Icons and chrome scale**

- R1. Activity targets stay at least 44 dp; glyphs are large enough to read at arm's length on a portrait phone.
- R2. The five activities are recognizable as Explorer, Search, Source Control, Run and Debug, and Extensions — not five similar punctuation marks.
- R3. Explorer header actions (new file, new folder, collapse folders) use the same size and contrast rules as R1.

**Explorer**

- R4. With a folder open, the explorer shows a nested tree: folders distinct from files, children indented under parents, expand and collapse per folder, root labeled with the workspace folder name.
- R5. Explorer header offers new file, new folder, and collapse all folders, without opening the overflow menu.
- R6. New file and new folder land in the selected directory, or the workspace root if none is selected, and appear in the tree after create.
- R7. In portrait, opening a file from the tree closes the sidebar so the editor is full width.

**Search**

- R8. The search activity is the product search: query, case and regex flags already on `SearchQueryDTO`, hit list, tap-to-open.
- R9. Find in Files from the palette uses that same search session (same query and hits), not a second empty UI.
- R10. Tapping a hit opens the file at that line and, in portrait, closes the sidebar so the editor is full width.

**Run and debug**

- R11. A primary Run action runs the commuting work in the integrated terminal at `posixRoot` without opening the debug sidebar.
- R12. Run means: current file via an interpreter already on the device if one applies; otherwise a workspace task if one exists; otherwise the panel states why nothing ran.
- R13. Start / Continue / Stop never appear as a three-button drawer that is the only debug UI and covers the editor.
- R14. Those commands are enabled only when they can act on a session; otherwise the panel Debug tab states unavailable with a reason, not silent no-ops.
- R15. While a debug session is running or stopped, the editor stays full width in portrait; stop line and output use Monaco and the panel, plus a compact bar that does not replace the editor.

**Terminal**

- R16. Opening Terminal starts (or resumes) a builtin shell in the open workspace folder (`PtySpawnDTO.cwd` = `posixRoot`).
- R17. The happy path does not ask A1 to install Termux, Magisk, or any companion app.
- R18. If spawn fails, the panel shows the error and a labeled probe fallback; it does not present the probe as the product terminal.

**Editor look**

- R19. Title, tabs, activity, sidebar, panel, status, and Monaco share one dark workbench palette from the selected `workbench.colorTheme`.
- R20. In portrait, word wrap defaults on and the minimap is off.
- R21. Line numbers and extension-based highlighting remain visible; chrome contrast stays readable in sunlight-ish indoor light.

**Contracts and regression**

- R22. UI still does not import `vs/*`. Frozen C-* field names are not renamed.
- R23. Edit, save, palette dismiss, last-folder resume, SCM activity, extensions VSIX install, and tasks keep working.
- R24. Landscape may keep a side column within the existing layout clamp; this plan does not require landscape to look different from portrait parts.

### Key Flows

- F1. Nested browse and create
  - **Trigger:** A1 has a folder open and taps Explorer.
  - **Actors:** A1
  - **Steps:** Tree shows the workspace root and nested folders. A1 expands a directory, taps new file or new folder, names it, sees it in the tree, opens a file; sidebar closes; editor is full width.
  - **Covered by:** R4, R5, R6, R7

- F2. Search from the activity
  - **Trigger:** A1 taps Search (or Find in Files).
  - **Actors:** A1
  - **Steps:** Drawer shows query and flags, not an empty title. Hits appear. A1 taps a hit; file opens at the line; portrait sidebar closes.
  - **Covered by:** R8, R9, R10

- F3. Run without covering the editor
  - **Trigger:** A1 taps Run (toolbar or command) with a folder open.
  - **Actors:** A1
  - **Steps:** Panel Terminal (or Output) opens. Command runs at `posixRoot`. Debug sidebar does not open. Editor stays visible. Failure reason appears in the panel if nothing can run.
  - **Covered by:** R11, R12, R16

- F4. Debug with editor visible
  - **Trigger:** A1 starts debugging when a session can actually start.
  - **Actors:** A1
  - **Steps:** Compact bar plus panel Debug tab; Monaco shows the stop line; Continue / Stop work or the panel says why; portrait editor remains full width.
  - **Covered by:** R13, R14, R15

- F5. Builtin workspace terminal
  - **Trigger:** A1 opens Terminal with a folder open.
  - **Actors:** A1
  - **Steps:** Panel Terminal is the product path. Shell cwd is the workspace. A1 types a command and sees output. No install prompt.
  - **Covered by:** R16, R17, R18

### Acceptance Examples

- AE1. Empty search activity is gone
  - **Covers R8, R9.**
  - **Given** a folder with at least one UTF-8 file containing a unique string.
  - **When** A1 opens the search activity and submits that string.
  - **Then** hits list that file and line; the activity is not a title-only placeholder.

- AE2. Portrait pick dismisses the drawer
  - **Covers R7, R10.**
  - **Given** portrait with the explorer or search drawer open.
  - **When** A1 opens a file from the tree or a search hit.
  - **Then** `sidebarOpen` is false and the editor is full width.

- AE3. Run does not open the debug drawer
  - **Covers R11, R12, R13.**
  - **Given** a folder open and a runnable current file or a workspace task.
  - **When** A1 invokes Run.
  - **Then** the debug activity drawer does not open; output is in the panel; the editor remains visible.

- AE4. Dead debug buttons are not the product
  - **Covers R14.**
  - **Given** no debug session can start (no adapter / failed launch).
  - **When** A1 opens Run and Debug.
  - **Then** Start / Continue / Stop are not presented as working controls covering the editor; the panel states unavailable.

- AE5. Terminal cwd is the workspace
  - **Covers R16, R17, R18.**
  - **Given** a folder open and PTY spawn succeeds.
  - **When** A1 opens Terminal and runs `pwd` (or equivalent).
  - **Then** the printed path is `posixRoot`; no install prompt; probe copy is absent.

- AE6. Probe is failure-only
  - **Covers R18.**
  - **Given** PTY spawn fails.
  - **When** A1 opens Terminal.
  - **Then** the panel shows the error and labeled probe copy; the editor does not crash.

- AE7. Explorer create chrome
  - **Covers R5, R6.**
  - **Given** a folder open on Explorer.
  - **When** A1 uses header new file and new folder, then collapse all.
  - **Then** both entries exist under the intended parent; folders are collapsed without using the overflow menu.

- AE8. Theme-coherent chrome
  - **Covers R19, R20.**
  - **Given** portrait with a file open and a selected `workbench.colorTheme`.
  - **When** A1 looks at title, tabs, status, activity, and Monaco.
  - **Then** they share that theme’s palette; wrap is on; minimap is off.

### Success Criteria

- A1 can complete a commute session on a portrait phone: browse a nested folder, create a file, search, run something, read the result, without empty giant panels or Run covering the code.
- A reviewer can fail the work by screenshot: empty search activity, 78%-class debug drawer as the only run UI, probe-as-happy-path terminal, explorer without header create/collapse, or activity glyphs still unreadable punctuation.

### Scope Boundaries

**In this unit**

- Portrait workbench usability listed in the Goal Capsule.
- Run-in-terminal as the commuting Run.
- Honest compact debug chrome on top of the existing debug contract (`DebugLaunchDTO`, `DebugStoppedDTO`).

**Deferred for later**

- Wave 9: notebooks, merge editor, comments.
- Wave 10: chat, MCP, Settings Sync.
- Real DAP adapter process (today’s fixture launch may remain the debug engine; this plan does not require a new debug protocol).
- C-CFG on-device durability (`memoryFs` ceiling).
- SCM decorations in the tree, breadcrumbs, Timeline, multi-root, split editor groups.
- Marketplace / remote extension install (local VSIX stays).

**Outside this product's identity**

- Expo, Flutter, embedding the desktop workbench DOM.
- Termux or any companion app as a required terminal.
- iOS shipping.
- Remote SSH.
- UI importing `vs/*` or renaming frozen C-* fields.

<!-- ce-section: work-relationships -->
### How This Work Fits Together

This plan owns **portrait workbench usability** after Waves 1–8 Host gates.
The surrounding e2e breakdown is the current understanding, not a committed extra roadmap.

- `docs/plans/BRcode_e2e/master-plan.md` — frozen C-* names. This plan **Depends on** those names and **Does not reopen** Waves 1–8 kernel leaves.
- `docs/plans/BRcode_e2e/UI/01-portrait-workbench.md` / `UI/03-activity-sidebar.md` — layout parts and `ActivityId`. This plan **Extends** those parts’ *contents and look*, not the part set.
- `docs/plans/BRcode_e2e/Workspace/01-explorer-editors.md` / `Workspace/03-search.md` — tree and `SearchQueryDTO` / `SearchHitDTO`. This plan **Fills chrome holes** those leaves left (header actions, search activity host).
- `docs/plans/BRcode_e2e/Terminal/01-integrated-terminal.md` — panel terminal at `posixRoot`. This plan **Requires the happy path** those acceptance criteria already named, including no companion install.
- `docs/plans/BRcode_e2e/Debug/01-debug-session.md` — fixture debug. This plan **Changes the portrait surface** (compact + panel) and **Adds** commuting Run-in-terminal. It **Can proceed independently of** a real DAP adapter.
- `docs/plans/2026-08-17-002-feat-portrait-editor-chrome-plan.md` — earlier burger / probe-terminal slice. This plan **Supersedes** probe-as-product-terminal and unfinished-looking chrome for the commuting loop.
- Wave 9 / Wave 10 — **Can proceed independently of** this unit and stay deferred.

### Dependencies / Assumptions

- A folder is already openable (SAF + `posixRoot` + mirror). This plan does not redo open-folder.
- `/system/bin/sh` exists on the target device; PTY spawn at `posixRoot` is the product terminal when it succeeds.
- Interpreters for R12 (`node`, `python3`, and so on) are used only when already on the device PATH; absence is a panel reason, not an install funnel.
- `SearchQueryDTO` already has `isRegex`, `isCaseSensitive`, `include`, `exclude`. Search activity surfaces the flags the overlay already has; it does not invent new query fields.
- Fixture `debugLaunch` may still be the debug engine. R14 allows unavailable; it does not require a new DAP stack.
- Unverified on-device: whether PTY spawn currently fails for A1 because of cwd, SELinux, or missing shell — planning confirms; product behavior on failure is R18 either way.

### Outstanding Questions

**Resolve Before Planning**

- None.

**Deferred to Planning**

- None. Glyph medium, compact-bar placement, interpreter order, and sidebar width are KTD1, KTD3, KTD4, and KTD7.

### Sources

- `docs/plans/BRcode_e2e/master-plan.md` — frozen DTOs; Wave 9/10, iOS, SSH out.
- `docs/plans/BRcode_e2e/progress.md` — Waves 1–8 done; fixture debug and terminal probe ceilings.
- `docs/plans/BRcode_e2e/UI/01-portrait-workbench.md`, `UI/03-activity-sidebar.md`, `Workspace/01-explorer-editors.md`, `Workspace/03-search.md`, `Terminal/01-integrated-terminal.md`, `Debug/01-debug-session.md`.
- Device-reported holes: icons, run/debug covering the editor, terminal not builtin, editor look, empty search activity, explorer hierarchy and create/collapse chrome.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **Scale `Text` glyphs; no icon package.** Activity `fontSize` ≥ 24 on 44 dp hits; five distinct unicode metaphors (folder, search, branch, run, extensions). Explorer header uses the same hit size. Instantiates KD6 (session-settled: user-directed — chosen over keeping tiny punctuation glyphs: they were unreadable). No new icon dependency is a how-level default, not a product ban on vectors. Governs R1, R2, R3.
- KTD2. **Find in Files opens the search activity.** One search session (query, `isRegex`, `isCaseSensitive`, hits). Remove the empty activity placeholder. Do not keep a second full-screen search modal as the product path. Instantiates KD2. Governs R8, R9, R10.
- KTD3. **Compact debug lives in the title row.** Run (play) always. Continue / Stop only while `getStopped()` is set. `launch` / `startDebug` must not `setSidebarOpen(true)`. Debug activity may list breakpoints; it is not the run surface. Instantiates KD3. Governs R11, R13, R14, R15.
- KTD4. **Run writes a cmdline into C-TERM at `posixRoot`.** Order: `.sh`/`.bash` → `/system/bin/sh`; `.js`/`.mjs`/`.cjs` → `node`; `.py` → `python3` then `python`; else `runTask` if exactly one workspace task, else panel reason. Missing binary → panel reason, not an install funnel. Instantiates KD8. Governs R11, R12.
- KTD5. **`mkdir` on `IFileService`, no new DTO fields.** `create` already returns `FileEntryDTO`. Add `mkdir(dirUri, name)` returning `{type:'directory',...}`. POSIX uses existing `posix.mkdir`. SAF uses `DocumentsContract.createDocument` with `vnd.android.document/directory`. Export `create` and `mkdir` from `src/host/files.ts`. Instantiates KD5. Governs R5, R6.
- KTD6. **Drive chrome colors from `chromeTokens`; wrap on at ready.** Extend tokens with `sidebar`, `activity`, `status` (still derived from `workbench.colorTheme`). Apply to title, tabs, activity, sidebar, panel, status. `wrapOn` defaults true; send `{type:'wrap', enabled:true}` on Monaco ready. Minimap stays off (`monaco/index.html` already `minimap.enabled: false`). Instantiates KD7. Governs R19, R20, R21.
- KTD7. **Portrait picker dismiss; keep drawer fraction while open.** `onOpenFile` and search-hit open call `setSidebarOpen(false)` when `orientation === 'portrait'`. Leave `SIDEBAR_PORTRAIT_FRACTION` unchanged. Instantiates KD9. Governs R7, R10, R15.

### High-Level Technical Design

Portrait parts stay `C-UI-LAYOUT`. This work fills view bodies and look.

```mermaid
flowchart LR
  u1[U1 chrome]
  u2[U2 explorer]
  u3[U3 search]
  u5[U5 terminal]
  u4[U4 run]
  u1 --> u2
  u1 --> u3
  u5 --> u4
```

Search state stays in `EditorShell` (query, flags, hits) and renders in the search activity. Terminal bind stays `src/ui/terminal.ts`. Run is a thin Host helper that `spawn`s then `write`s one line.

### Assumptions

- `/system/bin/sh` exists when PTY spawn succeeds.
- `node` / `python3` may be absent; R12 then falls through to task or a panel reason.
- Fixture `debugLaunch` remains the debug engine; compact chrome does not wait on a real DAP adapter.
- Explorer create uses Host `IFileService`, not a new AndroidFileService API.
- No `docs/solutions/` learnings exist for this topic.

### Implementation Constraints

- UI must not import `vs/*`. Do not Metro-bundle `vendor/vscode`.
- Do not rename frozen C-* fields. `mkdir` is a Host method, not a new DTO.
- Do not add an icon npm dependency.
- Do not require Termux or any companion install.
- Keep `ActivityId` set unchanged.

### Sequencing

U1 (chrome) first so later units inherit tokens and hit sizes.
U2 and U3 after U1, parallel.
U5 before U4 (Run uses the product PTY path).
U4 last.

### Risks

- SAF folder create can fail on some providers; fail closed with `FileError` and keep the tree usable.
- PTY spawn may still fail on device; R18 is the product, not a hidden retry to Termux.
- `EditorShell.tsx` is already large; prefer extracting `SearchPane` / explorer header rather than growing the file without bound.

---

## Implementation Units

### U1. Readable chrome and theme tokens

- **Goal:** Activity glyphs readable at arm's length; workbench parts share `chromeTokens`; portrait wrap on; minimap off.
- **Requirements:** R1, R2, R3, R19, R20, R21, R22, R24
- **Files:** `src/ui/EditorShell.tsx`, `src/ui/layout.ts`, `src/host/themes.ts`, `src/host/__tests__/themes.test.ts`, `src/ui/__tests__/layout.test.ts`, `android/app/src/main/assets/monaco/index.html` (minimap already off — verify only)
- **Approach:** Raise activity/explorer header icon `fontSize` to ≥ 24; keep `minWidth`/`minHeight` 44. Replace punctuation glyphs with five distinct labels (text still OK). Extend `ChromeTokens` and apply `backgroundColor`/`borderColor` from tokens on title, tabs, activity, sidebar, panel, status instead of leftover hardcoded `#333` / `#007acc` bars. Default `wrapOn` to true; on Monaco `ready`, send wrap. Do not add a minimap message if HTML already disables it.
- **Test scenarios:**
  - Activity glyph map has five distinct non-punctuation-only entries; hit style stays ≥ 44.
  - `chromeTokens` returns sidebar/activity/status for both known theme ids.
  - Wrap default true is observable (unit around the default or a small `editorChrome` helper).
- **Verification:** `npx jest src/host/__tests__/themes.test.ts src/ui/__tests__/layout.test.ts`
- **Done when:** R1–R3 and R19–R21 can fail from a screenshot of activity + status + Monaco wrap.

### U2. Explorer tree chrome and mkdir

- **Goal:** Nested tree with folder/file distinction, workspace root label, header new file / new folder / collapse all; portrait file-open dismisses sidebar.
- **Requirements:** R4, R5, R6, R7, R22, R23
- **Files:** `src/ui/FileTree.tsx`, `src/ui/explorer.ts`, `src/ui/EditorShell.tsx`, `src/core/files.ts`, `src/host/files.ts`, `src/host/__tests__/files.test.ts`, `src/ui/__tests__/FileTree.test.tsx`, `src/ui/__tests__/explorer.test.ts`, `specs/NativeBRCoreFS.ts`, `android/app/src/main/java/com/brcode/app/NativeBRCoreFSModule.kt`, `specs/__tests__/nativeModules.test.ts`
- **Approach:** FileTree: folder vs file glyph, keep indent, show workspace folder name as a non-toggle root label. Explorer header: three 44 dp actions. New file reuses `IFileService.create` via `src/host/files.ts`. New folder uses new `mkdir(dirUri, name)` (POSIX `posix.mkdir`; SAF directory MIME). Parent is selected directory URI or explorer root. Collapse all clears `expanded`. Portrait: `onOpenFile` sets `sidebarOpen` false. Do not invent FileEntry fields.
- **Test scenarios:**
  - `mkdir` returns `type: 'directory'` under posix memory FS; list shows it.
  - `mkdir` outside posixRoot / tree fails `FOREIGN`.
  - FileTree renders a directory child indented; collapse-all helper clears expanded keys.
  - Explorer header actions exist (testIDs) without going through the overflow menu.
- **Verification:** `npx jest src/host/__tests__/files.test.ts src/ui/__tests__/FileTree.test.tsx src/ui/__tests__/explorer.test.ts specs/__tests__/nativeModules.test.ts`
- **Depends on:** U1

### U3. Search activity hosts C-SEARCH

- **Goal:** Search activity is query + flags + hits; Find in Files uses that session; tap hit opens file and closes portrait sidebar.
- **Requirements:** R8, R9, R10, R22, R23
- **Files:** `src/ui/EditorShell.tsx`, `src/ui/searchHits.ts`, `src/ui/__tests__/searchHits.test.ts`, `src/host/__tests__/search.test.ts` (no Host query change unless a flag is unwired)
- **Approach:** Extract a small search pane (query, Aa, `.*`, hit list) used as `activeActivity === 'search'` body. `workbench.action.findInFiles` sets `activeActivity` to `'search'` and `sidebarOpen` true; do not open a second empty modal as the product path. Reuse existing `scan()` / overlay flag state. Hit press: load + `goto` + portrait `sidebarOpen` false. Delete the title-only `activity-placeholder-search` path.
- **Test scenarios:**
  - A helper `openSearchActivity()` returns `{activeActivity:'search', sidebarOpen:true}`.
  - Hit-open helper in portrait returns `sidebarOpen: false`.
  - Search pane is not the placeholder label-only view (testID on query field / hits list).
- **Verification:** `npx jest src/ui/__tests__/searchHits.test.ts src/ui/__tests__/layout.test.ts src/host/__tests__/search.test.ts`
- **Depends on:** U1

### U4. Run in terminal and compact debug

- **Goal:** Primary Run executes in the panel terminal without opening the debug drawer; Start/Continue/Stop are compact and honest.
- **Requirements:** R11, R12, R13, R14, R15, R22, R23
- **Files:** `src/host/run.ts` (new, keep tiny), `src/host/__tests__/run.test.ts`, `src/host/commands.ts`, `src/host/debug.ts`, `src/ui/EditorShell.tsx`, `src/ui/panelHost.tsx`, `src/host/__tests__/debug.test.ts`, `src/host/__tests__/commands.test.ts`
- **Approach:** Add `workbench.action.debug.run`. `runActive` maps extension → cmdline (KTD4), `spawn` at `posixRoot`, `write` the line, open panel Terminal, leave sidebar closed. If no interpreter and no task, set panel Debug/Terminal text to the reason. Title-row Run always; Continue/Stop only when `getStopped()` is defined. Remove the three `menuRow` Start/Continue/Stop as the debug activity body (breakpoints list OK). `startDebug` must not open the sidebar. Failed fixture launch → panel reason, controls disabled.
- **Test scenarios:**
  - `.py` → `python3` (then `python`); `.js` → `node`; `.sh` → `/system/bin/sh`.
  - Unknown extension with no tasks → undefined session + `lastRunError` string.
  - `startDebug` / run helpers do not flip a `sidebarOpen` argument to true (pure helper).
  - Continue/Stop no-op when not stopped (existing debug tests still pass).
- **Verification:** `npx jest src/host/__tests__/run.test.ts src/host/__tests__/debug.test.ts src/host/__tests__/commands.test.ts`
- **Depends on:** U5

### U5. Product terminal at posixRoot

- **Goal:** Opening Terminal is builtin workspace PTY; probe copy only after spawn failure; no install prompt.
- **Requirements:** R16, R17, R18, R23
- **Files:** `src/ui/terminal.ts`, `src/ui/panelHost.tsx`, `src/ui/EditorShell.tsx`, `src/ui/__tests__/terminal.test.ts`, `src/ui/__tests__/panelHost.test.ts`
- **Approach:** On Terminal tab visible with a folder open, `openTerm` if idle. Show `session.cwd` (posixRoot) in the Terminal tab header. Keep `PROBE_LABEL` only when `mode === 'probe'`; wording must say fallback, not “install Termux/Magisk”. Happy path must not mention companion apps. Existing spawn cwd stays `identity.posixRoot`.
- **Test scenarios:**
  - `openTerm` with identity calls `spawn` with `cwd: posixRoot`.
  - Spawn reject → probe mode + label includes “fallback”; label does not include Termux.
  - `pwd` path assertion already in terminal tests still holds.
- **Verification:** `npx jest src/ui/__tests__/terminal.test.ts src/ui/__tests__/panelHost.test.ts`
- **Depends on:** none (before U4)

---

## Verification Contract

Repo commands (no Makefile):

- Per unit: Jest files listed on that unit.
- After all units: `npx jest` (full suite).
- `npm run lint`
- `npm run typecheck`

Do not add emulator gates to this plan. Portrait screenshot checks in each unit’s **Done when** are implementer/reviewer signals, not CI.

---

## Definition of Done

- Product Contract R1–R24 hold; AE1–AE8 can be checked against UI behavior.
- Every U-ID’s test scenarios pass via the named Jest files.
- `npx jest`, `npm run lint`, and `npm run typecheck` are green.
- UI still has no `vs/*` imports; no C-* field renames; no icon package; no Termux happy path.
- Abandoned experiments are not left in the diff.
- `docs/plans/BRcode_e2e/progress.md` gets one line that this chrome plan is the next UI slice (do not mark e2e Host gates undone).

