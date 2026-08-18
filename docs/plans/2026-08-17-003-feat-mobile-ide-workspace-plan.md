---
title: Mobile IDE Workspace Slice - Plan
type: feat
date: 2026-08-17
origin: docs/plans/2026-08-17-002-feat-portrait-editor-chrome-plan.md
artifact_contract: ce-unified-plan/v1
artifact_readiness: implementation-ready
product_contract_source: ce-plan-bootstrap
execution: code
---

# Mobile IDE Workspace Slice - Plan

## Goal Capsule

- **Objective:** Incremental VS Code-like workspace on the existing RN 0.87 + Monaco + SAF host: resume last folder, editor tabs, command palette, quick open, find-in-file, status bar.
- **Authority:** This plan. Stack is frozen (no Expo, Flutter, EH, Termux/PTY, iOS).
- **Stop if:** Work changes the runtime stack or lands Extension Host, git, debugger, or Termux.
- **Open blockers:** None. Unattended run; scoping confirmation skipped.

---

## Product Contract

### Summary

After portrait chrome, a commuting developer reopens the last folder, keeps several files in tabs, jumps via command palette or quick open, finds text in the current file, and sees line/column in a status bar.

### Requirements

- R1. On launch, if a previously granted folder is still permitted, restore it without a picker.
- R2. If that grant is gone, show the create/open start screen.
- R3. Open files appear as tabs; tapping a tab loads that file; closing a tab does not close the folder.
- R4. Switching tabs while dirty asks to discard or cancel, same as file-tree switches.
- R5. Command palette lists editor commands (Save, New file, Find, Toggle terminal, Close folder, Quick open) and runs the chosen one.
- R6. Quick open filters files in the granted tree (bounded walk) and opens the selected file.
- R7. Find opens Monaco's find UI in the current editor.
- R8. Status bar shows line, column, language label, and dirty state.
- R9. No new JS native modules or npm dependencies. Persist last tree in existing Kotlin FS module prefs.

### Key Decisions

- KD1. **Resume via SharedPreferences on NativeBRCoreFS**, not a new storage library. Governs R1, R2, R9.
- KD2. **Tabs are chrome over one Monaco instance** (reload model on tab change). Governs R3, R4.
- KD3. **Palette and quick open are RN overlays**, not the VS Code workbench. Governs R5, R6.
- KD4. **Find is Monaco's built-in find widget.** Governs R7.

### Scope Boundaries

**In:** resume, tabs, palette, quick open, find, status bar.

**Out:** git, debug, LSP, Extension Host, Termux/PTY, iOS, minimap, breadcrumbs, activity bar, marketplace.

### Assumptions

- User directed unattended planning and implementation; no confirmation gates.
- Portrait chrome from `docs/plans/2026-08-17-002-feat-portrait-editor-chrome-plan.md` is the base.

---

## Planning Contract

### Key Technical Decisions

- KTD1. `getLastTreeUri` / `setLastTreeUri` / `clearLastTreeUri` on NativeBRCoreFS using app SharedPreferences.
- KTD2. Quick open walks `listChildren` with depth 8 and 400-file cap.
- KTD3. Protocol grows `find` host message and `cursor` web message. No extra WebView.

---

## Implementation Units

### U1. Resume last workspace

- **Goal:** Restore last granted folder. Covers R1, R2, R9.
- **Dependencies:** none
- **Files:** `specs/NativeBRCoreFS.ts`, `android/app/src/main/java/com/brcode/app/NativeBRCoreFSModule.kt`, `src/services/AndroidFileService.ts`, `src/services/__tests__/AndroidFileService.test.ts`, `src/ui/EditorShell.tsx`
- **Approach:** Persist URI on pick; on mount, restore if `hasPersistedPermission`; else empty start.
- **Test scenarios:**
  - Service round-trips last URI through native mocks.
  - Missing grant does not set workspace.
- **Verification:** Kill/relaunch with a grant still present shows the tree, not the start screen.

### U2. Tabs and status bar

- **Goal:** Multi-file tabs and Ln/Col/language/dirty. Covers R3, R4, R8.
- **Dependencies:** U1
- **Files:** `src/ui/EditorShell.tsx`, `src/ui/monaco/protocol.ts`, `src/ui/monaco/__tests__/protocol.test.ts`, `src/ui/MonacoEditor.tsx`, `scripts/copy-monaco.js`
- **Approach:** Tab strip under the toolbar; one Monaco; cursor posts from WebView.
- **Test scenarios:**
  - `cursor` messages parse to line/column.
  - Dirty tab switch uses the existing discard confirm.
- **Verification:** Two files open as tabs; status bar tracks caret.

### U3. Command palette, quick open, find

- **Goal:** Palette, file jump, find-in-file. Covers R5, R6, R7.
- **Dependencies:** U2
- **Files:** `src/ui/commands.ts`, `src/ui/__tests__/commands.test.ts`, `src/ui/EditorShell.tsx`, `src/services/AndroidFileService.ts`, `src/ui/MonacoEditor.tsx`, `scripts/copy-monaco.js`
- **Approach:** Filter helpers; overlays; Monaco `actions.find`.
- **Test scenarios:**
  - Palette filter matches title case-insensitively.
  - File filter matches basename; empty query returns all (capped list).
- **Verification:** Palette runs Save; quick open opens a file; find shows Monaco's finder.

---

## Verification Contract

| Signal | Done when |
| --- | --- |
| Jest on new tests | green |
| Emulator smoke | resume, tabs, palette, quick open, find, status bar |

---

## Definition of Done

- R1–R9 implemented on the frozen stack.
- README and `docs/ARCHITECTURE.md` describe the slice.

## Implementation status

Shipped 2026-08-17. Resume restores the last granted folder (not open tabs). Tabs, palette, quick open, find, and status bar smoked on emulator API 34. Center overlays dismiss on scrim tap, hardware Escape, and Android back.
