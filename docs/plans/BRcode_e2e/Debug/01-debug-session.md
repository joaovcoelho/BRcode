---
title: "Debug session (DAP via EH)"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 6
plan_id: Debug/01-debug-session
---

# Debug session (DAP via EH)

## Goal

A commuting developer sets a breakpoint in Monaco, launches a fixture program under `posixRoot`, and sees the stop line on the portrait debug activity — DAP through the Extension Host, not a BRcode-invented debugger. Additive on the RN 0.87 host: edit/save/IME keep working; debug chrome is a new activity plus C-EDITOR breakpoint glyphs.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`.

## Depends on

- `Core/06-extension-host.md` Done (`G-EH`). Debug adapters and `vscode.debug` live in the Node sidecar.
- `UI/02-editor-surface.md` Done (`G-EDITOR`). Breakpoint messages already in `C-EDITOR`.
- `UI/01-portrait-workbench.md` Done (`G-LAYOUT`). `ActivityId` includes `"debug"`.
- `UI/03-activity-sidebar.md` and `UI/04-panel.md` Done. Debug views in the drawer; REPL/output may use the panel.
- `Native/03-pty.md` then `Terminal/01-integrated-terminal.md` Done (`G-PTY`). Inferior / adapter cwd can be a PTY or EH `child_process` under `posixRoot`.
- `Languages/01-language-features.md` Done enough that a fixture debug extension can activate (Wave 5 exit).
- `Core/02-uri-workspace.md` (`G-URI`), `Core/04-commands-context.md` (`G-CMD`).
- Contracts consumed: `C-EH`, `C-EDITOR`, `C-URI`, `C-TERM`, `C-CMD`, `C-UI-LAYOUT`, `C-CFG` (`launch.json` via existing configuration, no new DTO).

## Inputs

- `C-EDITOR` Host→Web `{ type: "breakpoints", lines: number[] }`; Web→Host `{ type: "toggleBreakpoint", line: number }`. Stop line uses existing `goto` / caret — do not add editor messages.
- `C-EH` `ExtHostStatusDTO.state === "ready"`. Fill `MainThreadDebugService` (Wave 4 left it `NotImplemented`). Transport remains `extHost.protocol.ts` + DAP in `debugProtocol.d.ts`.
- `C-URI` `WorkspaceIdentity.posixRoot` → `DebugLaunchDTO.cwd`. Program paths must be child-of-`posixRoot`.
- `C-TERM` `PtySpawnDTO` / session when the adapter or inferior uses the integrated terminal. Do not spawn debugees with the old 8s `sh -c` probe.
- `C-CMD` launch, continue, step, stop, restart as vscode debug command ids.
- `C-UI-LAYOUT` `activeActivity === "debug"`.
- `C-CFG` workspace `launch.json` if present; this plan still launches from `DebugLaunchDTO` fields only.

## Outputs

Produces **`C-DEBUG`**. Downstream UI may depend only on:

```
DebugLaunchDTO { type, request: "launch"|"attach", program?, cwd }
DebugStoppedDTO { threadId, reason, line, column, uri }
```

Continue/step/terminate stay `C-CMD`. Breakpoint glyphs stay `C-EDITOR`. Do not add stack, scopes, or evaluate DTOs; Core may keep DAP internals. Publish `DebugStoppedDTO` on DAP `stopped`; UI shows `line` in Monaco.

## Vendor sources

- `vendor/vscode/src/vs/workbench/contrib/debug/common/debugProtocol.d.ts` — DAP types.
- `vendor/vscode/src/vs/workbench/contrib/debug/common/debug.ts` — `IDebugService` (VIEWLET_ID `workbench.view.debug`).
- `vendor/vscode/src/vs/workbench/contrib/debug/common/abstractDebugAdapter.ts`, `contrib/debug/node/debugAdapter.ts` — adapter spawn (Node, EH side).
- `vendor/vscode/src/vs/workbench/contrib/debug/browser/debug.contribution.ts`, `breakpointEditorContribution.ts`.
- `vendor/vscode/src/vs/workbench/api/browser/mainThreadDebugService.ts`
- `vendor/vscode/src/vs/workbench/api/common/extHostDebugService.ts`

Inject Android implementations; do not embed `electron-browser` debug. Patch only if a constructor is sealed.

## Acceptance criteria

1. **Given** EH ready and a fixture debug adapter, **When** A1 toggles a breakpoint (gutter / `toggleBreakpoint`) and launches with `DebugLaunchDTO` (`cwd` = `posixRoot`), **Then** the session stops and UI shows `DebugStoppedDTO.line` in Monaco.
2. **Given** portrait activity `"debug"`, **When** the session is stopped, **Then** the sidebar reflects the stop; 44 dp controls for continue/stop via `C-CMD`; editor full width when the drawer is closed.
3. **Given** `C-EDITOR` `breakpoints` lines, **When** A1 reopens the file, **Then** glyphs match Host state (not a second breakpoint store in the WebView).
4. **Given** missing adapter / bad `program`, **When** A1 launches, **Then** launch fails closed (command rejection or EH error); no hung session; `DebugStoppedDTO` is not published (failure path).
5. **Given** a debug session, **When** A1 saves another file, **Then** C-FILE save, palette dismiss, and last-folder resume still work.

## Examples of done

- UI: portrait, glyph on the fixture line; after launch, caret/`goto` on that line; debug activity selected.
- API: launch `{ "type": "<fixture>", "request": "launch", "program": "file:///…/posixRoot/fixture.js", "cwd": "file:///…/posixRoot" }` then stop `{ "threadId": 1, "reason": "breakpoint", "line": 4, "column": 1, "uri": "file:///…/fixture.js" }`.
- Native: adapter process parented to the EH sidecar (not Hermes); cwd under `posixRoot`; DAP `stopped` in sidecar logs.

## Definition of done

- [ ] Acceptance criteria pass
- [ ] Published outputs match `C-DEBUG` (no silent field rename)
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-DEBUG | Emulator API 34+: fixture program + breakpoint | Launch hits breakpoint; UI shows `DebugStoppedDTO.line` |
| G-DEBUG | Jest: toggleBreakpoint → debug model → `breakpoints` message | Lines round-trip; failed launch does not emit `DebugStoppedDTO` |

## Integration gate (what the next plan may assume)

- `MainThreadDebugService` is implemented, not `NotImplemented`.
- UI consumes `C-DEBUG` + `C-EDITOR` only. Watch/variables may exist in Core but are not Host-contract required.
- Inferior and adapter cwd is `posixRoot`. Child-of-tree stays.
- Wave 7 extensions may contribute `debuggers`; they reuse this session, not a second DAP stack.

## Out of scope

Compound launches, disassembly, memory view, debug visualizers. Notebook kernels (Wave 9). Remote-SSH attach (D7). Rich REPL beyond panel text already owned by `Languages/02` / `C-TERM`. Git (`SCM/01-git.md`). Marketplace (`Extensions/01-management.md`).

## Stop if

Stack change (Expo, Flutter, embedding the desktop workbench DOM), or editing `vendor/vscode` in-tree instead of injection/`patches/`. Stop if DAP is reimplemented in Hermes, or a second debug wire is invented beside `C-DEBUG` / `C-EDITOR`.
