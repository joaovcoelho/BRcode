---
title: "Testing API via Extension Host"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 8
plan_id: Automation/02-testing
---

# Testing API via Extension Host

## Goal

A commuting developer installs a fixture test extension, sees one test in a portrait panel list, runs it, and sees pass or fail. Discovery and run use VS Code’s testing API on the Node sidecar (C-EH). Additive on the RN 0.87 host.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`.

## Depends on

- `Core/01-host-kernel.md` (G-HOST-BOOT)
- `Core/04-commands-context.md` (G-CMD)
- `Core/06-extension-host.md` (G-EH)
- `Extensions/01-management.md` (G-EXT — local `.vsix` install)
- `UI/04-panel.md` (list + output live in the panel)
- `UI/02-editor-surface.md` (optional jump via C-EDITOR `goto`)
- Contracts consumed: `C-HOST`, `C-URI`, `C-CMD`, `C-EH`, `C-EXT`, `C-EDITOR`

Wave 8 may run in parallel with `Automation/01-tasks.md`; this leaf does not wait on G-TASK.

## Inputs

**C-EH** — `ExtHostStartDTO` / `ExtHostStatusDTO`. Transport is existing RPC (`rpcProtocol.ts` + `extHost.protocol.ts`). This plan **fills** `MainThreadTesting` / `ExtHostTesting`. Do not invent a second testing protocol.

**C-EXT** — fixture `.vsix` in `extensionsDir`; `ExtensionDTO.enablement === "enabled"`; after reload EH activates it.

**C-CMD** — `executeCommand` for run/refresh (VS Code testing command IDs). Palette remains a view over C-CMD.

**C-URI** — `TestItemDTO.uri` is a Host URI (`file:` under `posixRoot`, or mapped display URI). No new scheme.

**C-EDITOR** — if `uri` + `range.line` are set, jump uses existing `{ type: "goto", line }`.

## Outputs

**Produces C-TEST.** Host API the UI may see:

```
TestItemDTO { id: string, label: string, uri?: string, range?: { line: number } }
```

Map from `ITestService` / `ITestItem` onto `TestItemDTO` only. Do not add `state`, coverage, or message fields to the Host contract. Pass/fail is observed in the panel (and in the G-TEST signal), not as a new DTO.

Gate **G-TEST**: a fixture test extension reports one pass/fail.

`ActivityId` stays `explorer | search | scm | debug | extensions`. Do not add a testing activity; that would be a master-plan edit. The explorer is a **panel** list.

This plan does not extend C-EH’s start DTO.

## Vendor sources

Wrap, do not fork:

- `vendor/vscode/src/vs/workbench/contrib/testing/common/testService.ts` (`ITestService`)
- `vendor/vscode/src/vs/workbench/contrib/testing/common/testServiceImpl.ts`
- `vendor/vscode/src/vs/workbench/contrib/testing/common/testTypes.ts` (`ITestItem`, result enums — Core-only)
- `vendor/vscode/src/vs/workbench/contrib/testing/common/testItemCollection.ts`
- `vendor/vscode/src/vs/workbench/contrib/testing/browser/testing.contribution.ts`
- `vendor/vscode/src/vs/workbench/api/browser/mainThreadTesting.ts`
- `vendor/vscode/src/vs/workbench/api/common/extHostTesting.ts`
- `vendor/vscode/src/vs/workbench/api/common/extHostTestItem.ts`

Injection: register testing services on InstantiationService; implement the existing MainThread customer. Do not embed `testingExplorerView` DOM. A `patches/*.patch` only if a constructor is sealed; name it.

## Acceptance criteria

1. **Given** G-EH ready and a fixture test extension enabled, **When** A1 opens the Testing panel, **Then** one `TestItemDTO` is listed (`label` from the extension).
2. **Given** that item, **When** A1 taps Run (44 dp), **Then** the extension’s run completes and the panel reports **pass** or **fail** (G-TEST).
3. **Given** `uri` and `range.line` on the item, **When** A1 taps the item, **Then** Monaco goes to that line via C-EDITOR.
4. **Given** EH `crashed` or the extension never registers a controller, **When** A1 opens Testing, **Then** the panel shows a clear empty/error state; no hang.
5. **Given** portrait with burger closed, **When** the Testing panel is open, **Then** the editor is still full width minus padding (`G-LAYOUT`); landscape is the same parts.

## Examples of done

- **UI:** Bottom sheet titled Testing. One row, e.g. `adds one`. After Run, the row or a line under it says passed (or failed). No new activity-bar icon.
- **API:** `{ "id": "fixture/one", "label": "adds one", "uri": "file:///…/sample.test.js", "range": { "line": 4 } }`. Unknown extra RPC fields are ignored by UI.
- **Native / sidecar:** EH pid still `ready`. Fixture extension log shows one test run. No Hermes `child_process`.

## Definition of done

- [ ] Acceptance criteria pass
- [ ] Published outputs match C-TEST (`TestItemDTO` fields only)
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-TEST | Jest: map one `ITestItem` → `TestItemDTO` | `id`/`label`/`uri`/`range.line` only |
| G-TEST | Emulator API 34+: fixture `.vsix` + Run | Panel shows one pass or one fail |

Regression: open folder, edit, save, resume last folder, palette dismiss.

## Integration gate (what the next plan may assume)

- `ITestService` is registered; `MainThreadTesting` is not `NotImplemented`.
- UI consumes `TestItemDTO` + C-CMD only.
- Testing UI is the panel, not a new `ActivityId`.
- Coverage, continuous run, and testing peek are not required.

## Out of scope

- Tasks (`Automation/01-tasks.md`)
- Coverage decorations, continuous run, test peek, debug-from-test (`Debug/01-debug-session.md` already owns DAP)
- A Testing activity icon (needs master-plan `ActivityId` first)
- Marketplace test runners other than the fixture `.vsix`
- Chat / notebooks / iOS / remote

## Stop if

Stack change (Expo, Flutter, embedding desktop workbench / testing DOM), running EH on Hermes, `MANAGE_EXTERNAL_STORAGE`, or in-tree `vendor/vscode` edits instead of injection/`patches/`.
