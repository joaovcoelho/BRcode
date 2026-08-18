---
title: "Editor surface (Monaco protocol v2)"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 2
plan_id: UI/02-editor-surface
---

# Editor surface (Monaco protocol v2)

## Goal

A commuting developer still types in the shipped Monaco WebView (ITextModel stays in the WebView; Android IME CSS stays). The Host↔Web protocol grows **additively** so later language and debug waves can push diagnostics, answer completions, and show breakpoint glyphs — without a second editor and without the UI importing `vs/*`. Additive on `src/ui/monaco/protocol.ts`, the WebView page, and `EditorShell.tsx` / `MonacoEditor.tsx` only as needed to send/ignore the new messages.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`.

## Depends on

- Wave 1 Done: `Core/01-host-kernel.md` (G-HOST-BOOT), `Core/05-configuration-storage.md` (G-CFG observes `editor.fontSize` via existing `font` messages).
- Inside Wave 2 this plan is parallel with `UI/01-portrait-workbench.md` (does **not** wait for G-LAYOUT).
- Contracts consumed: existing C-EDITOR v1 messages in `src/ui/monaco/protocol.ts`; **C-CFG** `getConfiguration` / `updateConfiguration` for `editor.fontSize` only.
- Substrate: ITextModel in `android/app/src/main/assets/monaco/index.html`; IME workaround CSS on `textarea.inputarea`.

## Inputs

Existing Host→Web (unchanged): `load`, `saveRequest`, `saveResult`, `find`, `replace`, `goto`, `wrap`, `font`, plus Web→Host `ready`, `dirty`, `text`, `cursor`.

From **C-CFG** (read):

- `getConfiguration(section?: string, scope?: ConfigScope)` — this leaf only needs `editor.fontSize` so G-CFG remains true.
- `updateConfiguration` is owned by Core; the editor observes the value within one UI frame via the existing `font` message.

This plan does not read C-UI-LAYOUT, C-EH, or C-DEBUG. Completions/diagnostics/breakpoints are protocol slots; producers arrive in later waves.

## Outputs

Produces **C-EDITOR** v2 (extends `src/ui/monaco/protocol.ts`). Additive messages only — no rename of existing types.

Host → Web:

- `{ type: "diagnostics", items: MarkerDTO[] }`
- `{ type: "completions", items: CompletionDTO[], requestId: number }`
- `{ type: "breakpoints", lines: number[] }`

Web → Host:

- `{ type: "complete", requestId: number, position: {line, column} }`
- `{ type: "toggleBreakpoint", line: number }`

`MarkerDTO { severity: "error"|"warning"|"info"|"hint", line: number, column: number, endLine: number, endColumn: number, message: string, source?: string }`

`CompletionDTO { label: string, kind?: string, insertText: string, detail?: string }`

Gate: load/save/cursor still work; **unknown incoming messages are ignored** (forward compatible). Do not add hover, inlay, or DAP messages here.

## Vendor sources

Semantics only. Monaco in the WebView is the only VS Code visual in Chromium. Do not Metro-bundle these. No `patches/` expected for protocol typing.

- `vendor/vscode/src/vs/editor/common/model.ts` (ITextModel stays in WebView)
- `vendor/vscode/src/vs/editor/browser/widget/codeEditor/codeEditorWidget.ts`
- `vendor/vscode/src/vs/platform/markers/common/markers.ts`
- `vendor/vscode/src/vs/editor/contrib/suggest/browser/suggest.ts`
- `vendor/vscode/src/vs/workbench/contrib/debug/browser/breakpointEditorContribution.ts`

## Acceptance criteria

1. **Given** a UTF-8 file loaded in portrait, **when** the user types with IME and saves, **then** `load` / `dirty` / `text` / `saveResult` / `cursor` still round-trip and the IME CSS cover on `.inputarea` is unchanged.
2. **Given** C-EDITOR v2 types, **when** the Host encodes `diagnostics` / `completions` / `breakpoints`, **then** the WebView accepts them; unknown `type` values do not throw and are ignored.
3. **Given** the WebView, **when** it posts `complete` or `toggleBreakpoint` with the registry fields, **then** the Host parser returns those messages; extra JSON keys are ignored.
4. **Given** `editor.fontSize` via C-CFG, **when** configuration updates, **then** the editor observes it within one UI frame through the existing `font` message (G-CFG).
5. **Failure:** **Given** malformed JSON or a future unknown `type`, **when** `parseWebMessage` runs, **then** it returns null / skips the message and the buffer stays editable.

## Examples of done

- **UI:** Emulator: open a file, type (software keyboard), save; caret line/col still in the status bar. Injecting a sample `diagnostics` item does not blank the editor. IME CSS still present in `monaco/index.html`.
- **API:** `encodeHostMessage({ type: "breakpoints", lines: [3] })` and `parseWebMessage` of `{ type: "toggleBreakpoint", line: 3 }` match the registry. `{ type: "hover" }` (unknown) is ignored. No CDN URLs in payloads.
- **Native:** ITextModel remains inside the WebView (createModel in `index.html`). No second editor. No `src/ui` import of `vs/*`. `vendor/vscode` unchanged.

## Definition of done

- [ ] Acceptance criteria pass
- [ ] Published outputs match the named contracts (no silent field rename)
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`
- [ ] Existing protocol tests still pass; new tests cover v2 messages + unknown-type ignore
- [ ] ITextModel not moved to Hermes; IME CSS not removed

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-EDITOR | Jest on `src/ui/monaco/protocol.ts` + emulator IME type + save | Load/save/cursor work; v2 messages encode/parse; unknown inbound types ignored; IME type + save still succeed. |

## Integration gate (what the next plan may assume)

- C-EDITOR v2 field names are stable. Languages/debug **send** these messages; they do not invent parallel ones.
- ITextModel + IME workaround remain in the WebView.
- `Languages/01-language-features.md` may fulfill `complete` / `completions` and later diagnostics production; `Languages/02-diagnostics-output.md` may feed `diagnostics`.
- `Debug/01-debug-session.md` may set `breakpoints` lines and handle `toggleBreakpoint`; DAP itself is not this leaf.
- Layout parts are `UI/01`; this leaf does not change chrome.

## Out of scope

- LSP / hover / definition / format — `Languages/01-language-features.md`.
- Problems panel UI — `UI/04-panel.md` + `Languages/02-diagnostics-output.md`.
- Debug session / DAP — `Debug/01-debug-session.md`.
- Portrait parts — `UI/01-portrait-workbench.md`. Working-copy dirty model — `Workspace/02-working-copy.md`.
- Replacing Monaco with a native editor; embedding `workbench.desktop.main`.

## Stop if

Stack change (Expo, Flutter, embedding the desktop workbench DOM), or editing `vendor/vscode` in-tree instead of injection/`patches/`. Stop if ITextModel is moved out of the WebView or the IME CSS workaround is dropped without an equivalent that still types on API 34.
