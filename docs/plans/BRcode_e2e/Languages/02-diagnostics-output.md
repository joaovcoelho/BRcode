---
title: "Problems view and Output channel"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 5
plan_id: Languages/02-diagnostics-output
---

# Problems view and Output channel

## Goal

A commuting developer can open the portrait panel and see **Problems** (markers from the editor/EH) and **Output** (VS Code output channels). Squiggles stay in Monaco via C-EDITOR; the list lives in the C-UI-LAYOUT panel. One-handed: bottom sheet, 44 dp rows, VS Code dark tokens.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`. Problems render `MarkerDTO` from C-EDITOR. Output is VS Code’s output service shown as text in the panel — not a new DTO family.

## Depends on

- `UI/04-panel.md` Done (`G-LAYOUT`); panel part exists as a bottom sheet.
- `UI/02-editor-surface.md` Done (`G-EDITOR`); `Host → Web: { type: "diagnostics", items: MarkerDTO[] }` exists.
- `Core/06-extension-host.md` Done (`G-EH`) so MainThread diagnostics/output customers can attach.
- `Core/01-host-kernel.md`, `Core/04-commands-context.md` Done.
- Parallel with `Languages/01-language-features.md` (do not wait on it). Both consume `IMarkerService`; this leaf owns the panel lists.
- Consumes: `C-UI-LAYOUT`, `C-EDITOR` (`MarkerDTO`), `C-EH`, `C-CMD`, `C-HOST`.

## Inputs

From **C-UI-LAYOUT** (producer `UI/01` + panel in `UI/04`):

- `PartId` includes `"panel"`; `LayoutDTO { panelOpen, panelHeight, orientation }`
- Portrait: panel is a bottom sheet. This leaf **fills tabs inside that part**; it does not add `PartId` values.

From **C-EDITOR**:

- `MarkerDTO { severity: "error"|"warning"|"info"|"hint", line: number, column: number, endLine: number, endColumn: number, message: string, source?: string }`
- Existing `goto` to reveal a problem’s location.

From **C-EH**: RPC `extHost.protocol.ts`. This plan **fills** `MainThreadDiagnostics` and the MainThread output customer Wave 4 left as `NotImplemented`. Unrelated customers stay `NotImplemented`.

From **C-CMD**: commands such as `workbench.actions.view.problems`, `workbench.action.output.show` (VS Code ids) routed through `executeCommand` — palette is a view over C-CMD, not a second table.

## Outputs

No new contract ID. Publishes **views** on existing contracts:

- **Problems** tab in the C-UI-LAYOUT panel: a list of `MarkerDTO` (same fields, including optional `source`). Tap → C-EDITOR `goto` for that `line` (open file via existing workspace/C-FILE if the marker uri is not the active tab). Severity filters may be UI-only; do not add fields to `MarkerDTO`.
- **Output** tab: channel name + utf8 buffer from VS Code `IOutputService`. UI requests show/clear via C-CMD. Do **not** invent `OutputChannelDTO`; text is `Json`/`string` already allowed on command results.
- Keeps C-EDITOR `diagnostics` in sync with `IMarkerService` so Monaco squiggles and Problems do not diverge.

Downstream (`Automation/01-tasks.md`, `Debug/01-debug-session.md`) may assume the Output tab can display a named channel’s text.

## Vendor sources

Wrap / inject; do not embed workbench DOM:

- `vendor/vscode/src/vs/platform/markers/common/markers.ts` (`IMarkerService`)
- `vendor/vscode/src/vs/workbench/contrib/markers/` (contribution + markers view **logic**; RN list, not the desktop widget)
- `vendor/vscode/src/vs/workbench/services/output/common/output.ts` (`IOutputService`)
- `vendor/vscode/src/vs/workbench/contrib/output/` (channel registry; no `workbench.html`)
- `vendor/vscode/src/vs/workbench/api/common/extHost.protocol.ts` (diagnostics + output MainThread shapes)
- `vendor/vscode/src/vs/workbench/api/browser/mainThreadDiagnostics.ts` (or pin-equivalent under `api/browser/`)
- `vendor/vscode/src/vs/workbench/api/browser/mainThreadOutputService.ts` (or pin-equivalent)

Patch via `patches/` only if injection is impossible; justify in the executing notes.

## Acceptance criteria

1. **Given** the panel closed in portrait, **when** A1 opens Problems (command or panel tab), **then** the bottom sheet shows a Problems list; editor stays full width when the sheet is dismissed.
2. **Given** at least one `MarkerDTO` (fixture extension or Host test inject into `IMarkerService`), **when** Problems is open, **then** the row shows `severity`, `message`, and `line`; tapping it sends C-EDITOR `goto` to that line.
3. **Given** a fixture EH extension that appends a line to an output channel, **when** A1 opens the Output tab, **then** that text is visible in the panel (utf8).
4. **Given** zero markers, **when** Problems is open, **then** an empty state (not a spinner forever) and Monaco has `diagnostics: []`.
5. **Given** EH crashed or diagnostics customer unavailable, **when** A1 opens Problems/Output, **then** the panel shows a clear unavailable/empty state and the editor remains usable (fail closed).

## Examples of done

- **UI:** Portrait API 34+: panel sheet with tabs Problems | Output (Terminal tab may be empty until `Terminal/01`). Problems row “error · 3 · unexpected token” at 44 dp; tap jumps Monaco. Output shows fixture channel text on `#1e1e1e` with `#007acc` active tab.
- **API:** Host → Web `{ type: "diagnostics", items: [{ severity: "error", line: 3, column: 1, endLine: 3, endColumn: 8, message: "unexpected token", source: "fixture" }] }` and the Problems list contains that same object.
- **Native / EH:** `IMarkerService` change is the single source; sidecar `ready`; no extra marker JSON schema in `src/ui`.

## Definition of done

- [ ] Acceptance criteria pass
- [ ] Published outputs match C-EDITOR `MarkerDTO` (no silent field rename; no new output DTO)
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`
- [ ] Panel remains a C-UI-LAYOUT part; no second bottom overlay for Problems/Output

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| Wave 5 diagnostics | Jest: `IMarkerService` → `MarkerDTO[]` matches C-EDITOR `diagnostics`; emulator: Problems row + `goto` | Wave 5 exit: “diagnostics render in Monaco” plus this list is the same data |
| Output | Emulator or Jest Host | Fixture channel line appears in the Output tab |
| Regression | Emulator | Open folder, edit, save, palette dismiss still work; portrait editor full width with panel closed |

## Integration gate (what the next plan may assume)

- Problems and Output are tabs inside the existing panel part (alongside Terminal when `Terminal/01` lands).
- `MarkerDTO` is the only marker shape UI may read.
- `IOutputService` channels can be shown in the Output tab; tasks/debug may append later without a new contract.
- `MainThreadDiagnostics` and MainThread output are implemented; other EH customers remain untouched.

## Out of scope

- Completion / hover / definition / format providers — `Languages/01-language-features.md`
- Integrated terminal tab — `Terminal/01-integrated-terminal.md`
- Debug console / REPL — `Debug/01-debug-session.md`
- Comments, notebooks — Wave 9
- Filtering DSL, multi-root marker grouping beyond `folders.length === 1`

## Stop if

Stack change (Expo, Flutter, embedding desktop markers/output DOM), editing `vendor/vscode` in-tree instead of injection/`patches/`, inventing a second marker protocol, or taking `MANAGE_EXTERNAL_STORAGE` for “log files.”
