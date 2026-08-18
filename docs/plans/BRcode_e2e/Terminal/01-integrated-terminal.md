---
title: "Integrated terminal (C-TERM UI)"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 5
plan_id: Terminal/01-integrated-terminal
---

# Integrated terminal (C-TERM UI)

## Goal

A commuting developer opens the panel **Terminal** tab and types in a real session whose cwd is `posixRoot`. This is the product terminal. The Wave 0 `sh -c` overlay (8s timeout, cwd = app files dir) is no longer the primary UI. Palette **Toggle Terminal** and the toolbar `>_` open this tab.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`. PTY bytes and session identity are **C-PTY / C-TERM** only. Monaco remains the only Chromium VS Code visual — no xterm.js WebView, no `workbench` terminal DOM.

## Depends on

- `Native/03-pty.md` Done (native `NativeBRCorePty`: `spawn`, `write`, `resize`, `kill`). This leaf is **serial after** Native/03 inside Wave 5.
- `UI/04-panel.md` Done (`G-LAYOUT`); panel bottom sheet exists.
- `Core/02-uri-workspace.md` Done (`G-URI`); `posixRoot` exists.
- `Core/01-host-kernel.md`, `Core/04-commands-context.md` Done.
- Consumes: `C-PTY` (native), `C-URI`, `C-UI-LAYOUT`, `C-NATIVE` (`NativeBRCorePty`), `C-CMD`, `C-HOST`.
- Produces: **C-TERM** UI (`TerminalSessionDTO` + panel binding). `G-PTY` is proven **from the UI side** here.

## Inputs

From **C-PTY** (producer `Native/03`):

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
```

TurboModule methods: `spawn`, `write`, `resize`, `kill`.

From **C-URI**: `WorkspaceIdentity.posixRoot` — **cwd for spawn is `posixRoot`**, not the app files directory used by today’s probe.

From **C-UI-LAYOUT**: `panelOpen`, `panelHeight` (px, clamped). Resize PTY `rows`/`cols` when the sheet height changes; do not add layout fields.

From **C-CMD**: existing palette id that today toggles the overlay (`terminal` / `workbench.action.terminal.toggle`) must target this panel tab after the leaf.

## Outputs

This plan **produces C-TERM UI** (registry already names the DTO):

```
TerminalSessionDTO {
  id: string
  title: string
  cwd: string
}
```

- One interactive session in the panel Terminal tab: Host `spawn` with `PtySpawnDTO.cwd = posixRoot`; UI writes keystrokes via `write`; UI appends `PtyEvent` `data` as utf8; `exit`/`error` shown in the same view.
- Product path: panel tab. The `sh -c` overlay is removed from the happy path. **Probe may remain as fallback** until PTY spawn succeeds (status text must say it is the probe, cwd is not the workspace). Once `G-PTY` passes, Toggle Terminal must not prefer the overlay.
- Does not invent ANSI DTO, tab-id contract, or a second event union.

EH `MainThreadTerminal` stays `NotImplemented` except the minimum required to keep this one product session alive; extension-created terminals wait for later Extension/contributes work.

## Vendor sources

Inject Android implementations; do not embed contrib views:

- `vendor/vscode/src/vs/platform/terminal/common/terminal.ts`
- `vendor/vscode/src/vs/workbench/contrib/terminal/` (service/session model only)
- `vendor/vscode/src/vs/workbench/api/browser/mainThreadTerminalService.ts` (stub/`NotImplemented` unless a method is required for the single session)
- `vendor/vscode/src/vs/workbench/api/common/extHost.protocol.ts` (terminal shapes — do not replace with a custom RPC)

No in-tree copy of xterm. RN panel text (or an existing RN terminal widget) consumes `PtyEvent.data`.

## Acceptance criteria

1. **Given** a folder open (`posixRoot` on disk) and PTY native ready, **when** A1 opens Terminal (toolbar `>_` or Toggle Terminal) and types `echo hi` plus newline, **then** `hi` appears in the **panel** and the process is not the 8s `sh -c` probe (`G-PTY`).
2. **Given** that session, **when** A1 runs `pwd` (or equivalent), **then** the printed path is `posixRoot`, not `context.filesDir`.
3. **Given** `panelHeight` change (sheet drag or orientation), **when** the Terminal tab is visible, **then** Host calls `resize` with updated `cols`/`rows` and the session stays alive.
4. **Given** PTY `error` or spawn failure, **when** A1 opens Terminal, **then** the panel shows the error (or the labeled probe fallback) and the editor does not crash; Save/palette still work.
5. **Given** session `exit`, **when** A1 types again, **then** either a new `TerminalSessionDTO` is spawned or the view shows exited and a 44 dp restart control — no silent overlay takeover.

## Examples of done

- **UI:** Portrait, panel sheet, tab Terminal active (`#007acc`), log of utf8 data, 44 dp input or attached keyboard; no modal overlay on the happy path. Landscape may keep the same tab in the sheet.
- **API:** `PtySpawnDTO { cwd: "<posixRoot>", cols, rows, env, shell: "/system/bin/sh" }` → events `{ type: "data", bytes: "hi\n" }` after `write` of `echo hi\n`. `TerminalSessionDTO { id, title: "Terminal", cwd: "<posixRoot>" }`.
- **Native:** `NativeBRCorePty` process alive across multiple writes; killing the session does not kill the RN host. Probe `runCommand` is unused when spawn succeeded.

## Definition of done

- [ ] Acceptance criteria pass
- [ ] Published outputs match C-TERM `TerminalSessionDTO` and C-PTY events (no silent field rename)
- [ ] Jest or emulator signal named in **Measurement** (`G-PTY` from UI)
- [ ] README/ARCHITECTURE one-line: product terminal is PTY in the panel; probe is fallback only
- [ ] `vendor/vscode` unchanged except via `patches/`
- [ ] UI does not import `vs/*`; no xterm WebView

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-PTY | Emulator API 34+: panel Terminal; type `echo hi` + newline | `hi` visible in the panel; not `NativeBRCoreFS.runCommand` / 8s `sh -c` |
| C-TERM cwd | Same session `pwd` | Output is `posixRoot` |
| Regression | Emulator | Open folder, edit, save, resume last folder, palette dismiss; portrait editor full width with panel closed |

## Integration gate (what the next plan may assume)

- Product terminal is the panel tab bound to one C-PTY session with `cwd = posixRoot`.
- `G-PTY` holds from the UI: interactive echo works.
- `TerminalSessionDTO` is listable (single item is enough).
- Tasks (`C-TASK`) may later run in C-TERM without a new spawn protocol; they consume this session or an additional spawn using the same `PtySpawnDTO`.
- Toolbar/palette terminal entry points open the panel tab, not a parallel overlay (unless fallback).

## Out of scope

- Implementing the PTY TurboModule — `Native/03-pty.md` (already Done before this leaf)
- Problems / Output tabs — `Languages/02-diagnostics-output.md`
- Tasks.json runners — `Automation/01-tasks.md`
- Debug console — `Debug/01-debug-session.md`
- Termux userland / extra packages, multi-tab terminals, SSH (`D7` remote out)
- Extension `createTerminal` completeness beyond `NotImplemented`

## Stop if

Stack change (Expo, Flutter, embedding desktop workbench terminal / xterm.js as a second Chromium editor), editing `vendor/vscode` in-tree instead of injection/`patches/`, inventing a terminal protocol beside C-PTY/C-TERM, using `MANAGE_EXTERNAL_STORAGE`, or making the 8s `sh -c` probe the Wave 5 product path.
