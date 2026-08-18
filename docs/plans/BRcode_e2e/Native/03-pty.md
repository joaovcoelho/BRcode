---
title: "Native PTY (C-PTY)"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 5
plan_id: Native/03-pty
---

# Native PTY (C-PTY)

## Goal

A commuting developer can run an interactive shell whose cwd is `posixRoot`, not the 8-second `sh -c` probe in the app files directory. TDD Phase 3 (native terminal, ARM64, Termux-like) is the intent: a real PTY, a process environment, cwd = `posixRoot`. This leaf does **not** ship a Termux distro, proot, or package manager. Full integrated terminal chrome is `Terminal/01-integrated-terminal.md`. This leaf proves spawn/echo at `NativeBRCorePty`.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`.

## Depends on

- `Native/01-jsi-surface.md` Done (`G-JSI`) — `NativeBRCorePty.spawn|write|resize|kill` registered (stubs replaced here).
- `Native/02-saf-posix-mirror.md` Done (`G-MIRROR`) — `posixRoot` on disk.
- `Core/02-uri-workspace.md` Done (`G-URI`) — `WorkspaceIdentity.posixRoot`.
- Consumes `C-NATIVE`, `C-URI`, `C-MIRROR`. Wave 5: this leaf then `Terminal/01-integrated-terminal.md`. Does not require `G-EH` to prove spawn/echo.

## Inputs

`C-NATIVE` — `NativeBRCorePty` methods `spawn`, `write`, `resize`, `kill`. `NativeBRCoreProc.which` / `execFile` remain for non-PTY git/node spawn; they are not the terminal.

`C-URI` / `C-MIRROR` — cwd source:

- `WorkspaceIdentity.posixRoot` (always `file://` after a folder is open)
- `PtySpawnDTO.cwd` must be `posixRoot` or a subdirectory
- `MirrorStatusDTO.posixRoot` agrees with identity

`C-PTY` spawn fields this plan implements (frozen; do not add keys):

```
PtySpawnDTO {
  cwd: string                  // posixRoot or subdir
  cols: number
  rows: number
  env: { [k: string]: string }
  shell: string                // "/system/bin/sh" then upgraded
}
```

Wave 0 `NativeBRCoreFS.runCommand` (`ProcessBuilder("sh", "-c", command)` + 8s timeout, cwd = app `filesDir`) is the probe to retire from the product path.

## Outputs

Produces **`C-PTY`** (native half of `C-PTY` / `C-TERM`). Downstream may depend on:

```
PtySpawnDTO { cwd, cols, rows, env, shell }

PtyEvent =
  | { type: "data", bytes: string }      // utf8
  | { type: "exit", code: number }
  | { type: "error", message: string }

TerminalSessionDTO {
  id: string
  title: string
  cwd: string
}
```

`spawn` / `write` / `resize` / `kill` on `NativeBRCorePty` become real. `TerminalSessionDTO` is the session handle Terminal/01 binds; this leaf must be able to spawn a session with `cwd` = `posixRoot`. Shell starts as `"/system/bin/sh"`; upgrading the shell later must not change these DTOs.

Gate this leaf owns: **`G-PTY`** (spawn/echo). Panel layout and xterm chrome: `Terminal/01-integrated-terminal.md` (still `C-TERM`).

## Vendor sources

Inject an Android `IPtyService` that calls `NativeBRCorePty`. Do not run VS Code’s Node pty host on Hermes. Do not vendor-fork `node-pty` into `vendor/vscode`. No `patches/` unless a sealed constructor blocks injection (justify if used).

- `vendor/vscode/src/vs/platform/terminal/common/terminal.ts` — `IPtyService`, `ITerminalChildProcess`
- `vendor/vscode/src/vs/platform/terminal/node/ptyService.ts` — behavior to match via injection, not copy
- `vendor/vscode/src/vs/platform/terminal/node/terminalProcess.ts` — process/PTY semantics
- `vendor/vscode/src/vs/platform/terminal/node/terminalEnvironment.ts` — env sanitizing ideas; Android env is this leaf’s `PtySpawnDTO.env` plus cwd
- `vendor/vscode/src/vs/workbench/contrib/terminal/` — owned by Terminal/01 for UI; this leaf does not embed that DOM

Native implementation is Kotlin/C++ (openpty / POSIX PTY or equivalent on Android). UI may keep the existing overlay as the smoke surface; it must not import `vs/*`.

## Acceptance criteria

1. Given a folder open so `posixRoot` exists, when the Host `spawn`s with `PtySpawnDTO.shell === "/system/bin/sh"`, `cwd` = `posixRoot`, then a session exists (`TerminalSessionDTO.cwd` matches) and the process is a PTY, not `sh -c` with an 8s wait.
2. Given that session, when JS `write`s `echo hi` plus newline, then a `PtyEvent` `{ "type": "data", "bytes": … }` includes `hi` (`G-PTY`). Existing overlay may show it; full panel is Terminal/01.
3. Given `resize` with new `cols` / `rows`, when the PTY is alive, then the call succeeds without respawning. `kill` yields `{ "type": "exit", "code": number }` (or `error` if already dead).
4. Given `PtySpawnDTO.env`, when the shell runs `echo $VAR` for a key set in `env`, then data reflects that value. cwd of the process is `posixRoot`.
5. Failure: given `cwd` outside `posixRoot`, when `spawn` is called, then no process starts; `{ "type": "error", "message": string }` (fail closed). Do not fall back to the 8s probe.

## Examples of done

- UI: portrait overlay (or later panel) can show `hi` after `echo hi`. Placeholder “In-app probe. Cwd is the app files dir.” is gone from the product path. Burger/Monaco/save unchanged.
- API: spawn `{ "cwd": "<posixRoot>", "cols": 80, "rows": 24, "env": {}, "shell": "/system/bin/sh" }`. Events: `{ "type": "data", "bytes": "hi\n" }` then later `{ "type": "exit", "code": 0 }` on kill/exit. Session: `{ "id": "…", "title": "…", "cwd": "<posixRoot>" }`.
- Native: a child of `posixRoot` is the PTY cwd (`pwd` matches). `ps`/log shows a session process, not `waitFor(8, SECONDS)` on `sh -c`. No Termux bootstrap image in the APK.

## Definition of done

- [ ] Acceptance criteria pass
- [ ] Published outputs match the named contracts (no silent field rename)
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-PTY | Emulator: spawn at posixRoot, write `echo hi\\n`, observe data; Jest: PtyEvent fixtures + FOREIGN/out-of-tree spawn error | `echo hi` + newline shows `hi`; process is not the 8s `sh -c` probe. Open folder / edit / save / resume still works. |

## Integration gate (what the next plan may assume)

- `NativeBRCorePty` is a real PTY. `C-PTY` events are `data` / `exit` / `error` only.
- Default shell is `/system/bin/sh`. cwd is `posixRoot` or a subdir; otherwise spawn errors.
- `TerminalSessionDTO` can be listed for Terminal/01. Integrated view, xterm, and `C-UI-LAYOUT` panel are not required for `G-PTY`.
- `NativeBRCoreProc.execFile` is still the non-interactive spawn for git/node from Kotlin; EH stays a Node sidecar (`C-EH`).
- Probe `runCommand` is not the product terminal. Fail closed: no cwd escape from `posixRoot`.

## Out of scope

- Integrated terminal view, tabs, xterm, panel sheet — `Terminal/01-integrated-terminal.md` (`C-TERM` UI).
- Termux distro, `pkg`, proot-distro, shipping `bash`/`zsh` as the default, Magisk.
- Tasks running in the terminal — `Automation/01-tasks.md` (`G-TASK`).
- EH `MainThreadTerminal` completeness — filled when Terminal/01 + Core/06 customers exist; unimplemented EH customers stay typed `NotImplemented`.
- Debug adapters — `Debug/01-debug-session.md`. Git UI — `SCM/01-git.md`.
- iOS PTY.

## Stop if

Stack change (Expo, Flutter, embedding the desktop workbench DOM), or editing `vendor/vscode` in-tree instead of injection/`patches/`. Stop if the “PTY” is still `sh -c` plus timeout, if a Termux distro is bundled as the architecture, if EH is run on Hermes, or if cwd is the app `filesDir` instead of `posixRoot`.
