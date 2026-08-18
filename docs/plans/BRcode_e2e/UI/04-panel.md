---
title: "Panel bottom sheet"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 2
plan_id: UI/04-panel
---

# Panel bottom sheet

## Goal

A commuting developer opens a **bottom sheet** panel with tabs for **terminal**, **problems**, **output**, and **debug console**. Tab bodies are empty hosts until those waves, except the shipped `sh -c` terminal probe must remain reachable (move it into the terminal tab rather than deleting it). Portrait sheet; same parts in landscape. Additive on `EditorShell.tsx` after **C-UI-LAYOUT**. UI must not import `vs/*`.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`.

## Depends on

- `UI/01-portrait-workbench.md` Done (**G-LAYOUT**). After layout inside Wave 2; parallel with `UI/03-activity-sidebar.md`.
- Contracts consumed: **C-UI-LAYOUT** (`PartId` `"panel"`, `LayoutDTO.panelOpen`, `LayoutDTO.panelHeight`, `LayoutDTO.orientation`).
- Substrate: current terminal overlay (`termOpen` / `sh -c` probe). Keep that user-visible flow.

## Inputs

From **C-UI-LAYOUT** (read and update; no new fields):

- `LayoutDTO.panelOpen`
- `LayoutDTO.panelHeight` — px, already clamped by UI/01
- `LayoutDTO.orientation`
- `PartId` `"panel"`

This leaf does **not** consume C-PTY / C-TERM, C-DEBUG, or language marker APIs. Those producers fill tab bodies later. Do not invent a panel-tab DTO; tabs are chrome labels only.

Existing toolbar `>_` / command `terminal` should toggle `panelOpen` (and the terminal tab) instead of a separate full-screen Modal, without changing C-CMD ids in this leaf.

## Outputs

Extends **C-UI-LAYOUT** usage only. Does not produce C-PTY, C-TERM, or a new panel contract.

Invariants:

- Panel part hosts four tabs: terminal, problems, output, debug console.
- `panelOpen: false` ⇒ sheet not occupying the editor; G-LAYOUT (full-width editor when sidebar closed) still holds.
- `panelOpen: true` ⇒ bottom sheet at `panelHeight` (clamped). User can dismiss (scrim, drag, Android back, or the same toggle).
- Terminal tab: keep the MVP probe (command field + log) until `Terminal/01-integrated-terminal.md` / `Native/03-pty.md`.
- Problems, output, debug console: empty placeholders (no fake marker lists, no invented REPL protocol).

Later: `Languages/02-diagnostics-output.md` (problems/output), `Terminal/01-integrated-terminal.md` (terminal), `Debug/01-debug-session.md` (debug console) replace placeholders in place.

## Vendor sources

Map panel composites to RN sheet tabs. Do not embed panel DOM. No `patches/` expected.

- `vendor/vscode/src/vs/workbench/browser/parts/panel/panelPart.ts`
- `vendor/vscode/src/vs/workbench/common/views.ts`
- `vendor/vscode/src/vs/workbench/contrib/terminal/browser/terminalView.ts`
- `vendor/vscode/src/vs/workbench/contrib/markers/browser/markersView.ts`
- `vendor/vscode/src/vs/workbench/contrib/output/browser/outputView.ts`
- `vendor/vscode/src/vs/workbench/contrib/debug/browser/repl.ts`

## Acceptance criteria

1. **Given** G-LAYOUT in portrait, **when** the user opens the panel, **then** `panelOpen` is true, the sheet shows the four tabs, and the editor remains the center part (not replaced by a second workbench).
2. **Given** the terminal tab, **when** the user runs the existing probe command, **then** output still appears in that tab (MVP `sh -c` behavior); failure shows in the pane and does not crash the editor.
3. **Given** problems, output, or debug console, **when** the user selects that tab, **then** they see an empty host, not a new Host API call.
4. **Given** `panelOpen` true, **when** the user dismisses the sheet, **then** `panelOpen` is false and, with sidebar closed, the editor is full width again.
5. **Failure:** **Given** an oversize drag, **when** `panelHeight` would leave no editor, **then** height stays clamped (UI/01 clamp) and the session continues.

## Examples of done

- **UI:** Portrait: toggling terminal opens a bottom sheet with four tab labels; terminal tab has the probe input/log; other tabs empty. Dismissing the sheet returns to full-width Monaco.
- **API:** `{ panelOpen: true, panelHeight: <clamped>, orientation: "portrait", sidebarOpen: false, activeActivity: "explorer" }` remains **C-UI-LAYOUT**. No extra tab-id field in the registry.
- **Native:** Probe still uses the existing process path (not `NativeBRCorePty`). No PTY spawn. `vendor/vscode` unchanged. UI does not import `vs/*`.

## Definition of done

- [ ] Acceptance criteria pass
- [ ] Published outputs match the named contracts (no silent field rename)
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`
- [ ] Terminal probe still works; open folder / edit / save / palette dismiss still work
- [ ] UI does not import `vs/*`

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-LAYOUT (regression) | Portrait emulator: panel open and closed | Four tabs visible when open; terminal probe still runs; panel closed + sidebar closed ⇒ editor full width. |

Wave 2 exit gate G-PTY is **not** this leaf (`Native/03-pty.md` / `Terminal/01-integrated-terminal.md`).

## Integration gate (what the next plan may assume)

- Panel chrome + four tab slots exist. Later plans fill bodies; they do not add a second panel part.
- `panelOpen` / `panelHeight` remain the only panel fields in C-UI-LAYOUT.
- Probe may live in the terminal tab until C-TERM replaces it. Do not require C-PTY here.
- Problems/output stay empty until `Languages/02-diagnostics-output.md`. Debug console empty until `Debug/01-debug-session.md`.

## Out of scope

- Real PTY / integrated terminal — `Native/03-pty.md`, `Terminal/01-integrated-terminal.md`.
- Markers list / output channel — `Languages/02-diagnostics-output.md`.
- Debug REPL — `Debug/01-debug-session.md`. Tasks output — `Automation/01-tasks.md`.
- Activity drawer — `UI/03-activity-sidebar.md`. Monaco protocol — `UI/02-editor-surface.md`.
- Embedding the desktop panel DOM.

## Stop if

Stack change (Expo, Flutter, embedding the desktop workbench DOM), or editing `vendor/vscode` in-tree instead of injection/`patches/`. Stop if the portrait editor is no longer full width when the sidebar is closed, or if this leaf invents a PTY/debug wire format.
