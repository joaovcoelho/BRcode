---
title: Portrait Editor Chrome - Plan
type: feat
date: 2026-08-17
origin: docs/plans/2026-08-17-001-feat-android-editor-mvp-plan.md
artifact_contract: ce-unified-plan/v1
artifact_readiness: implementation-ready
product_contract_source: ce-brainstorm
execution: code
---

# Portrait Editor Chrome - Plan

## Goal Capsule

- **Objective:** Make the Android editor usable in portrait: full-width Monaco, burger file tree, command menu, create-or-open folder, working keyboard, and an in-app terminal probe — with chrome that looks finished, not like a prototype strip.
- **Authority:** This Product Contract. Surrounding mobile-VS-Code areas (git, debug, Extension Host, Termux/PTY, iOS) are not active scope.
- **Stop if:** Work expands into Termux, native PTY/Linux ARM64 binaries, Extension Host, marketplace, iOS shipping, or embedding the VS Code workbench.
- **Open blockers:** None.

---

## Product Contract

### Summary

A commuting developer opens BRcode on a phone, creates or picks an empty folder, and edits in a full-width dark editor with line numbers, extension-based highlighting, and a language label. The file tree is behind a top-left burger. A command menu covers Save, Copy, Delete, New file, Rename, and Close folder. A top-right control opens an in-app terminal they can type into and see output. The chrome is aligned, high-contrast, and touch-sized.

### Problem Frame

The shipped host can open a folder and show Monaco, but portrait layout, typing, highlighting, project start, and commands are not a commute session. The tree eats the screen, the editor does not take keyboard, and there is no create-folder path, command menu, or terminal.

### Key Decisions

- KD1. **Burger tree, full-width editor.** (session-settled: user-directed — chosen over a persistent/resizable strip: portrait gives the editor the width.) Governs R8, R9.
- KD2. **Create or pick an empty folder; no starter scaffold.** (session-settled: user-directed — chosen over Open-folder-only and over scaffolding html/py files.) Governs R1, R2.
- KD3. **In-app terminal probe in this slice.** (session-settled: user-directed — chosen over a stub, Termux companion, and deferring the pane.) Governs R13, R14.
- KD4. **Command menu is Save, Copy, Delete, New file, Rename, Close folder.** (session-settled: user-directed — chosen over Save-only and over Save/Copy/Delete without New/Rename/Close.) Governs R10, R11.
- KD5. **Line numbers, highlight by extension, visible language label.** (session-settled: user-directed — chosen over highlight-only and over adding minimap/breadcrumbs.) Governs R6, R7.
- KD6. **Finished-looking chrome, not prototype chrome.** (session-settled: user-directed — chosen over shipping the current strip as-is.) Governs R12.
- KD7. **Keep React Native chrome plus Monaco; do not embed the VS Code workbench.** (session-settled: user-directed — chosen over reusing the desktop workbench without rewrite.) Governs R8, R6.

### Requirements

**Start**

- R1. On first launch with no folder, the user can create a new empty folder or continue by picking an existing folder, then reach the editor.
- R2. Create-new grants persistable access to that empty folder the same way picking an existing folder does.
- R3. Cancelling either picker leaves the empty start screen and does not crash.

**Editor**

- R4. After a folder is open, tapping a UTF-8 text file loads it into Monaco; the user can type with the software keyboard and a hardware keyboard, and unsaved edits stay dirty until Save or discard.
- R5. Save writes the buffer through the granted folder and confirms only after a successful write; save failure keeps the dirty buffer and shows an error.
- R6. The editor shows line numbers and highlights syntax from the file extension, including Python, HTML, CSS, JavaScript, and other languages Monaco already knows; unknown extensions stay plaintext.
- R7. The current language is visible in the chrome while a file is open.

**Chrome**

- R8. In portrait, the editor is full width; the file hierarchy is behind a top-left burger and does not sit as a persistent strip.
- R9. Opening the burger shows the folder tree (expand directories, open files); dismissing it returns to the full-width editor.
- R10. A menu exposes Save, Copy, Delete, New file, Rename, and Close folder.
- R11. New file, Rename, Delete, and Copy apply to the current or selected file and stay inside the granted folder; Close folder returns to the start screen; destructive actions ask to confirm when the buffer is dirty or the file would be removed.
- R12. Toolbar, burger, menu, editor, and terminal share one dark VS-Code-like look: aligned controls, readable contrast, touch-sized hit targets, no leftover prototype strip layout.

**Terminal**

- R13. A top-right control opens an in-app terminal overlay the user can type into and see command output.
- R14. That terminal is a probe (not Termux, not a full PTY product). Failure to run a command shows an error in the pane rather than crashing the editor.

```mermaid
flowchart TB
  start[Start: Create or Open folder]
  editor[Portrait: burger + title + menu + terminal icon over full-width Monaco]
  tree[Burger overlay: file tree]
  term[Terminal overlay: prompt and output]
  start --> editor
  editor -->|burger| tree
  tree -->|file tap| editor
  editor -->|terminal icon| term
  term -->|dismiss| editor
```

### Actors

- A1. Commuting developer on an Android phone in portrait.
- A2. Implementer verifying on emulator or device.

### Key Flows

- F1. First-run create or open
  - **Trigger:** Cold start with no folder.
  - **Actors:** A1
  - **Steps:** Start screen → Create empty folder or Open folder → persist access → editor with burger.
  - **Covered by:** R1, R2, R3
- F2. Edit and save
  - **Trigger:** File tap in the burger tree.
  - **Actors:** A1
  - **Steps:** Load into Monaco → type → language label and highlighting match the extension → Save.
  - **Covered by:** R4, R5, R6, R7, R9
- F3. File commands
  - **Trigger:** Command menu.
  - **Actors:** A1
  - **Steps:** New / Rename / Copy / Delete / Close folder, with confirm on dirty buffer or delete.
  - **Covered by:** R10, R11
- F4. Terminal probe
  - **Trigger:** Top-right terminal control.
  - **Actors:** A1
  - **Steps:** Overlay opens → type a command → see output or an error in the pane → dismiss to the editor.
  - **Covered by:** R12, R13, R14

### Acceptance Examples

- AE1. Covers F1 / R1 / R2. Given a first launch, when A1 creates an empty folder, then the editor opens on that folder without a second picker.
- AE2. Covers F2 / R4 / R6. Given `app.py` in the folder, when A1 opens it and types, then Python highlighting and line numbers are visible and keystrokes appear in the buffer.
- AE3. Covers F2 / R7. Given `index.html` open, when A1 looks at the chrome, then the language label reads as HTML.
- AE4. Covers F3 / R11. Given a dirty buffer, when A1 chooses Delete or Close folder, then the app asks to confirm and does not silently discard.
- AE5. Covers F4 / R13 / R14. Given the editor, when A1 opens the terminal and runs a simple command, then output or an error appears in the overlay and the editor is still there after dismiss.
- AE6. Covers R8 / R12. Given a portrait phone, when a folder is open and the burger is closed, then the editor uses the full width and the chrome looks like one editor, not a leftover split strip.

### Success Criteria

- A1 can complete F1–F4 on a portrait emulator or phone without a laptop keyboard as the only input.
- A2 would not describe the chrome as a prototype strip in a screenshot review.

### Scope Boundaries

**In this document**

- Portrait chrome, burger tree, command menu, create/open empty folder, keyboarded Monaco with highlighting and language label, in-app terminal probe, visual polish.

**Deferred for later**

- Termux companion, native PTY, ARM64 Linux binaries.
- Git, debugger, search, command palette, tabs, activity bar, minimap, breadcrumbs.
- Extension Host, LSP, marketplace.
- iOS shipping.

**Outside this product's identity**

- Embedding the desktop VS Code workbench or a code-server/PRoot IDE in the WebView.

<!-- ce-section: work-relationships -->
### How This Work Fits Together

This document owns **portrait editor chrome and workflow**. The list below is the current understanding of surrounding work, not a committed roadmap.

- Shipped Android host (SAF folder, Monaco, Save) — **Depends on:** this chrome extends that host.
  - Terminal as a product (Termux vs PTY vs probe promotion) — **Depends on:** R13/R14 existing as a pane; **Still to decide:** companion vs in-app shell as the long-term answer.
  - Git on device — **Can proceed independently of:** this chrome once a folder is open.
  - Debug / LSP / Extension Host — **Depends on:** host and language story; **Shares:** the editor identity; blocked by Hermes/`child_process` until a later plan.
  - iOS — **Can proceed independently of:** Android chrome; dormant by prior product decision.

### Dependencies / Assumptions

- The React Native 0.87 Android host, SAF tree access, and Monaco WebView from `docs/plans/2026-08-17-001-feat-android-editor-mvp-plan.md` remain the base.
- Monaco already ships language support in the APK assets; this slice maps extensions onto that, it does not add a new highlighter.
- "Empty folder" means a user-created directory with no required starter files.
- An in-app probe can exec a simple command on the device/emulator; cwd is the app files dir, not the SAF tree.

### Outstanding Questions

**Deferred to Planning**

- None remaining as product forks. Mechanism notes live in Key Technical Decisions.

### Sources / Research

- `docs/plans/2026-08-17-001-feat-android-editor-mvp-plan.md` — shipped MVP; deferred terminal/PTY; Monaco in WebView; SAF.
- `TDD - BRcode.pdf` — Phase 3 Termux-like PTY and Phase 4 Monaco + RN chrome; this slice is chrome plus a probe, not Phase 3.
- Current host: start screen is Open folder only; Monaco model is plaintext; no burger, command menu, or terminal implementation.

---

## Planning Contract

Product Contract unchanged (no R-ID splits). Planning adds HOW only.

### Assumptions

- Scoping confirmation skipped: user asked for `ce-plan` then `ce-work` with no further check-ins.
- Doc review skipped on the same instruction; residual review is opt-in later.

### Key Technical Decisions

- KTD1. **Create folder reuses the SAF tree picker.** Create and Open both call `openDocumentTree`. Create copy tells A1 to use the system New folder control, then Use this folder. Same persistable grant as Open. Chosen over inventing a non-existent create-tree intent.
- KTD2. **Mutations use `DocumentsContract` under the granted tree.** New file / Rename / Delete / Copy call `createDocument` / `renameDocument` / `deleteDocument` plus read/write for copy. Child-of-tree check stays the existing `isUnderTree` gate. Governs R11.
- KTD3. **Terminal probe is `sh -c` with a timeout, not a PTY.** Kotlin `ProcessBuilder` on the FS TurboModule, cwd = app files dir, combined stdout/stderr, hard kill after a few seconds. Overlay is RN `TextInput` + log, not xterm.js. Governs R13, R14.
- KTD4. **Language is an extra `load` field.** Host maps file extension → Monaco language id and injects `{type:'load', text, language}`. Line numbers stay on. Governs R6, R7.
- KTD5. **Burger is a full-screen overlay; editor stays `flex:1`.** No persistent split, no drag gutter. VS Code dark tokens (`#1e1e1e` editor, `#007acc` accent, 44dp min hit targets). Governs R8, R12.
- KTD6. **Keyboard: keep `adjustResize`, `textZoom=100`, viewport meta, focus on tap, and `keyboardDisplayRequiresUserAction={false}`.** If IME still fails on WebView, fall back to a RN `TextInput` overlay is out of scope for this slice — fix WebView focus instead.

### High-Level Technical Design

```mermaid
flowchart TB
  empty[EmptyWorkspace Create or Open]
  saf[NativeBRCoreFS openDocumentTree]
  shell[EditorShell full-width Monaco]
  burger[Burger overlay FileTree]
  menu[Command menu]
  term[Terminal overlay runCommand]
  empty --> saf --> shell
  shell --> burger
  shell --> menu
  menu --> saf
  shell --> term
```

---

## Implementation Units

### U1. Portrait chrome, burger tree, polish

- **Goal:** Full-width editor, top-left burger tree, finished dark toolbar. Covers R8, R9, R12, AE6.
- **Dependencies:** none
- **Files:** `src/ui/EditorShell.tsx`, `src/ui/FileTree.tsx`, `src/ui/EmptyWorkspace.tsx`, `App.tsx`
- **Approach:**
  1. Remove the persistent split/gutter from the editor body.
  2. Toolbar: burger, title, language label slot, overflow, terminal icon. Min 44dp hits, dark VS-Code colors, safe-area already in `App.tsx`.
  3. Burger opens a left overlay listing the existing `FileTree`; tap outside or back dismisses.
- **Patterns to follow:** existing `FileTree` expand/list; `workspaceStore`.
- **Test scenarios:**
  - Covers AE6. With a workspace set, burger closed, the editor view is flex-full and no 120dp tree strip is mounted.
  - Opening burger then a directory still expands children via `onOpenDir`.
- **Verification:** Portrait screenshot shows full-width editor and a burger, not a split strip.
- **Execution note:** Smoke on the emulator after JS reload; layout is the proof.

### U2. Highlighting, line numbers, language label, keyboard

- **Goal:** Extension-based highlighting, line numbers, language chip, typing works. Covers R4, R6, R7, AE2, AE3.
- **Dependencies:** U1
- **Files:** `src/ui/monaco/protocol.ts`, `src/ui/monaco/__tests__/protocol.test.ts`, `src/ui/MonacoEditor.tsx`, `scripts/copy-monaco.js`, `src/ui/EditorShell.tsx`
- **Approach:**
  1. Extend `load` with `language`.
  2. Map extensions (py, html, css, js, and the rest Monaco already ships) in the host; unknown → plaintext.
  3. Monaco `lineNumbers: 'on'`, keep viewport/`textZoom`/focus-on-tap.
- **Test scenarios:**
  - `encodeHostMessage({type:'load', text, language:'python'})` round-trips.
  - `app.py` maps to `python`; `noext` maps to `plaintext`.
- **Verification:** Open `app.py` on device: line numbers, Python tokens, language label, keystrokes land.

### U3. Create or open folder start screen

- **Goal:** Two actions on the empty screen, both SAF tree grants. Covers R1, R2, R3, AE1.
- **Dependencies:** U1
- **Files:** `src/ui/EmptyWorkspace.tsx`, `src/ui/EditorShell.tsx`
- **Approach:**
  1. Create and Open both call `pickTree`.
  2. Create subtitle: use the system New folder control, then Use this folder.
  3. Cancel stays on the empty screen.
- **Test scenarios:**
  - Empty workspace renders both Create and Open.
  - Cancel path does not set `workspaceUri`.
- **Verification:** Create → system sheet → new folder → editor opens on it.

### U4. Command menu and SAF mutations

- **Goal:** Save, Copy, Delete, New file, Rename, Close folder inside the tree. Covers R5, R8–R11, AE4.
- **Dependencies:** U3
- **Files:** `specs/NativeBRCoreFS.ts`, `android/app/src/main/java/com/brcode/app/NativeBRCoreFSModule.kt`, `src/services/AndroidFileService.ts`, `src/services/__tests__/AndroidFileService.test.ts`, `src/ui/EditorShell.tsx`
- **Approach:**
  1. Add `createFile`, `renameEntry`, `deleteEntry`, `copyFile` on the existing FS module; keep `isUnderTree`.
  2. Menu actions prompt for a name where needed; delete/close confirm when dirty or deleting.
  3. Refresh the tree after mutations.
- **Test scenarios:**
  - Service `create`/`rename`/`delete`/`copy` call native with tree+uri and never log file bodies.
  - Foreign uri still throws.
- **Verification:** New file appears in the burger tree; rename/delete/copy round-trip; Close returns to start.

### U5. In-app terminal probe

- **Goal:** Top-right overlay, type a command, see output or error. Covers R13, R14, AE5.
- **Dependencies:** U1
- **Files:** `specs/NativeBRCoreFS.ts`, `NativeBRCoreFSModule.kt`, `src/services/AndroidFileService.ts`, `src/ui/EditorShell.tsx`, `src/services/__tests__/AndroidFileService.test.ts`
- **Approach:**
  1. `runCommand(command)` → `sh -c` with timeout; return stdout, stderr, exitCode.
  2. Overlay: input, Run, scrollback; dismiss returns to editor.
  3. Cwd is app files dir; do not claim SAF as the shell cwd.
- **Test scenarios:**
  - Service surfaces stdout/stderr/exitCode from native.
  - Empty command is rejected in JS before native.
- **Verification:** `echo hi` prints in the overlay on the emulator.

---

## Verification Contract

| Signal | Applies | Done when |
| --- | --- | --- |
| Jest on touched tests | U2, U4, U5 | suite green |
| `npx eslint` on touched TS | all | no errors |
| Emulator smoke | U1–U5 | AE1–AE6 visible: burger, highlight, keyboard, menu, terminal overlay |

---

## Definition of Done

- R1–R14 have an implementation unit and a test or emulator signal.
- No Termux, PTY, Extension Host, or VS Code workbench embed landed.
- Portrait chrome no longer shows a persistent tree strip.

## Implementation status

Shipped 2026-08-17 on `feat/android-editor-mvp` and smoked on emulator API 34 (open folder, burger, save, terminal probe, language label). Create folder is the same SAF picker as Open (KTD1). Typing in Monaco needed an IME CSS fix after E2E (stock 1x1 textarea). New-file names no longer get a forced `.txt` suffix.
