---
title: Editor Power Tools - Plan
type: feat
date: 2026-08-17
origin: docs/plans/2026-08-17-003-feat-mobile-ide-workspace-plan.md
artifact_contract: ce-unified-plan/v1
artifact_readiness: implementation-ready
product_contract_source: ce-plan-bootstrap
execution: code
---

# Editor Power Tools - Plan

## Goal Capsule

- **Objective:** Add the next VS Code-like editor tools on the frozen RN 0.87 + Monaco + SAF host: search in files, go to line, replace, word wrap, font size.
- **Authority:** This plan. Stack stays RN + Hermes + Monaco WebView + SAF.
- **Stop if:** Work lands Extension Host, git product UI, Termux/PTY, iOS, or a new JS native module/npm dependency.
- **Open blockers:** None. Unattended run; scoping confirmation skipped.

---

## Product Contract

### Summary

A commuting developer searches the granted folder, jumps to a line, replaces in the current file, wraps long lines, and bumps font size from the command palette — without leaving the existing chrome.

### Requirements

- R1. Search in Files takes a query, scans the granted tree (same walk cap as quick open), and lists filename + line + preview.
- R2. Tapping a hit opens that file and moves the caret to that line.
- R3. Empty query does not scan; oversize files are skipped, not thrown to the user.
- R4. Go to Line prompts for a 1-based line number and moves the caret; invalid input is ignored.
- R5. Replace opens Monaco's find/replace UI in the current editor.
- R6. Toggle Word Wrap switches wrap on/off and keeps the choice for the session.
- R7. Increase/Decrease Font Size steps Monaco font size between 10 and 22.
- R8. All of R1–R7 are reachable from the command palette. No new npm packages.

### Key Decisions

- KD1. **Search is JS over existing `walkFiles` + `read`**, not a native grep. Governs R1–R3.
- KD2. **Go to line / wrap / font / replace are Monaco host messages**, one WebView. Governs R4–R7.
- KD3. **Git stays deferred** — SAF trees are not a POSIX cwd. Governs stop-if.

### Scope Boundaries

**In:** search in files, go to line, replace, word wrap, font size, palette entries.

**Out:** git, LSP/problems, debug, Extension Host, Termux/PTY, iOS, minimap, breadcrumbs, split editor, workspace-wide replace.

### Assumptions

- Unattended planning; 003 workspace slice is the base.
- Product Contract preservation: new contract, not an enrichment of 003.

---

## Planning Contract

### Key Technical Decisions

- KTD1. Pure `searchInText` helper (query, file body → hits) unit-tested without native I/O. Scan skips `OVERSIZE` and caps total hits at 200.
- KTD2. Protocol adds `goto`, `wrap`, `font`, `replace`. Cursor still reported by existing `cursor` messages.
- KTD3. Font size starts at 12 (current Monaco default). Wrap starts off.

### High-Level Technical Design

```mermaid
flowchart LR
  palette[Command palette] --> search[Search overlay]
  search --> walk[walkFiles]
  walk --> read[read each file]
  read --> hits[Hit list]
  hits --> open[load + goto line]
  palette --> monaco[Host message]
  monaco --> editor[Monaco actions / options]
```

---

## Implementation Units

### U1. Search in files

- **Goal:** Query the granted tree and jump to a hit. Covers R1, R2, R3, R8.
- **Dependencies:** none
- **Files:** `src/ui/searchHits.ts`, `src/ui/__tests__/searchHits.test.ts`, `src/ui/commands.ts`, `src/ui/__tests__/commands.test.ts`, `src/ui/EditorShell.tsx`, `src/services/AndroidFileService.ts`
- **Approach:**
  1. Add `searchInText` (case-insensitive substring, line previews trimmed).
  2. EditorShell overlay: query, scan via `walkFiles` + `read`, skip oversize, cap 200 hits.
  3. Hit press loads the file then `goto`.
- **Patterns to follow:** `src/ui/commands.ts` filter helpers; quick-open overlay in `EditorShell`.
- **Test scenarios:**
  - Query `foo` in `a\nfoo bar\n` yields one hit at line 2 with preview containing `foo bar`.
  - Empty query yields no hits.
  - Case-insensitive match.
  - Hit cap: 201 matching lines returns 200.
- **Verification:** Palette “Search in Files” finds a known string in a granted file and opens that line.

### U2. Go to line, replace, wrap, font

- **Goal:** Caret jump, replace UI, wrap, font size. Covers R4–R8.
- **Dependencies:** U1
- **Files:** `src/ui/monaco/protocol.ts`, `src/ui/monaco/__tests__/protocol.test.ts`, `src/ui/MonacoEditor.tsx`, `scripts/copy-monaco.js`, `src/ui/commands.ts`, `src/ui/__tests__/commands.test.ts`, `src/ui/EditorShell.tsx`
- **Approach:**
  1. Host messages `goto` / `replace` / `wrap` / `font`.
  2. Palette + a Go to Line prompt.
  3. Status bar shows wrap state and font size.
- **Patterns to follow:** existing `find` host message.
- **Test scenarios:**
  - `goto` encodes `{type:'goto', line: 10}`.
  - `wrap` and `font` encode without CDN URLs.
  - Palette lists Go to Line, Replace, Toggle Word Wrap, Increase/Decrease Font Size.
- **Verification:** Each palette command changes the visible editor (caret, replace widget, wrap, font).

### U3. Docs

- **Goal:** README and architecture name the power-tools slice.
- **Dependencies:** U1, U2
- **Files:** `README.md`, `docs/ARCHITECTURE.md`
- **Approach:** Roadmap checkbox + one architecture sentence. No stack rewrite.
- **Test expectation:** none -- documentation only.
- **Verification:** Docs match shipped commands.

---

## Verification Contract

| Signal | Done when |
| --- | --- |
| Jest on new tests | green |
| Emulator smoke | search hit jump, go to line, replace, wrap, font |

---

## Definition of Done

- R1–R8 on the frozen stack.
- Docs updated.

## Implementation status

Shipped 2026-08-17. Search-in-files hit jump, replace widget, wrap, and font size smoked on emulator API 34. Go to Line is in the palette and overflow menu.
