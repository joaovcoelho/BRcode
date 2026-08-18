---
title: "JSI native surface (C-NATIVE)"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 1
plan_id: Native/01-jsi-surface
---

# JSI native surface (C-NATIVE)

## Goal

A commuting developer still opens a SAF folder, edits, and saves on the shipping RN 0.87 host. After this plan the Host can call one TurboModule inventory for architecture, files, PTY, process, and app helpers — no second bridge style. Existing `NativeBRCore` and `NativeBRCoreFS` stay. New modules are named exactly as C-NATIVE. PTY methods may stub until `Native/03-pty.md`. Additive: last-folder resume, Monaco save, and the `sh -c` probe keep working.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`.

## Depends on

- `Core/01-host-kernel.md` Done (`G-HOST-BOOT`). Wave 1 lists this leaf in parallel with `Core/02`, `Core/04`, `Core/05` after the kernel.
- Consumes `C-HOST` (`bootHost`, `HostHandle`). Does not require `C-URI`, `C-FILE`, or `C-MIRROR`.

## Inputs

`C-HOST` (producer `Core/01-host-kernel.md`), fields this plan reads:

- `bootHost(): Promise<HostHandle>`
- `HostHandle.ready: boolean`
- `HostHandle.vscodeVersion: string` (`"1.133.0"`)
- `HostHandle.revision: string` (`"r1"`)

Master: the architecture ping remains a native health check inside boot. This leaf keeps `NativeBRCore.getArchitecture()` as that ping. Wave 0 SAF methods on `NativeBRCoreFS` (open/list/read/write/create/rename/delete/copy, persistable grant, last-tree prefs, `runCommand`) are inputs to keep, not redesign.

## Outputs

Produces **`C-NATIVE`**. Downstream may depend only on this inventory. Names frozen; do not add a second module naming scheme.

Existing (keep):

- `NativeBRCore` — `getArchitecture`
- `NativeBRCoreFS` — all Wave 0 methods

Add (methods are the contract; no extra DTOs in this leaf):

| Module | Methods (min) |
| --- | --- |
| `NativeBRCoreFS` | keep + `posixRoot()`, `mirrorSync()` |
| `NativeBRCorePty` | `spawn`, `write`, `resize`, `kill` |
| `NativeBRCoreProc` | `which`, `execFile` (git/node spawn from Kotlin, not EH) |
| `NativeBRCoreApp` | clipboard, share, openExternal, appDirs |

`NativeBRCorePty` may stub: each method is registered and callable. Real PTY, `PtySpawnDTO`, and `PtyEvent` are `Native/03-pty.md` / `C-PTY`. `posixRoot()` / `mirrorSync()` are callable; bidirectional SAF sync is `Native/02-saf-posix-mirror.md` / `C-MIRROR`. `runCommand` stays until Native/03.

Gate this leaf owns: **`G-JSI`**.

## Vendor sources

Wrap/implement via Android TurboModules + Core injection. Do not copy these files into `src/` or `android/`. No `patches/` unless a sealed constructor blocks injection (none expected here).

- `vendor/vscode/src/vs/platform/files/common/files.ts` — `IFileService` / `IFileSystemProvider` (FS module is native backing; Core/03 binds it)
- `vendor/vscode/src/vs/platform/clipboard/common/clipboardService.ts` — `IClipboardService` (backed by `NativeBRCoreApp` clipboard)
- `vendor/vscode/src/vs/platform/opener/common/opener.ts` — `IOpenerService` (backed by openExternal)
- `vendor/vscode/src/vs/platform/environment/common/environment.ts` — `INativeEnvironmentService` (`appRoot`, `tmpDir`, `userDataPath`, `extensionsPath` as meaning of `appDirs`; do not publish a new DTO)
- `vendor/vscode/src/vs/platform/process/common/process.ts` — process queries; `which` / `execFile` are the C-NATIVE spawn helpers, not an EH polyfill
- `vendor/vscode/src/vs/platform/terminal/common/terminal.ts` — `IPtyService` (stub surface only; do not implement `ptyService.ts`)

UI talks Host APIs / existing `src/host` facades. Specs live under `specs/` with the C-NATIVE names. Kotlin/C++ stays under `android/` and `shared/` (today: `NativeBRCoreFSModule.kt`, `BRCoreFSPackage.kt`, `shared/NativeBRCore.cpp`, `OnLoad.cpp`).

## Acceptance criteria

1. Given the portrait app after `bootHost()`, when JS reads `NativeBRCore.getArchitecture()`, then a non-empty ABI string returns and `HostHandle.ready` is true.
2. Given Jest, when each C-NATIVE module name is imported, then the mock exposes the methods in the C-NATIVE table (`posixRoot`, `mirrorSync`, `spawn`, `write`, `resize`, `kill`, `which`, `execFile`, clipboard, share, openExternal, `appDirs`) and existing `NativeBRCoreFS` file methods.
3. Given emulator API 34+, when a smoke path calls every C-NATIVE module, then none throw for “module missing”; PTY stubs must not replace the overlay with a real session (Native/03).
4. Given A1 opening a granted folder, when they list/edit/save as today, then SAF behavior is unchanged (`application/octet-stream` create, child-of-tree checks, last-folder resume).
5. Failure: given `TurboModuleRegistry.getEnforcing` for a name not in C-NATIVE, when boot or a test asks for it, then it fails closed (throw/reject). Do not register alias modules.

## Examples of done

- UI: portrait `EditorShell` unchanged at screenshot level (burger, tabs, Monaco, palette). No new chrome.
- API: `bootHost()` still yields `{ "ready": true, "vscodeVersion": "1.133.0", "revision": "r1" }`. `NativeBRCore.getArchitecture()` still returns e.g. `"arm64-v8a"`. New methods are callable; this leaf does not add JSON keys beyond C-HOST / C-NATIVE names.
- Native: log or test output that `NativeBRCore`, `NativeBRCoreFS`, `NativeBRCorePty`, `NativeBRCoreProc`, `NativeBRCoreApp` installed. `runCommand` still `sh -c` with 8s timeout in the app files dir.

## Definition of done

- [ ] Acceptance criteria pass
- [ ] Published outputs match the named contracts (no silent field rename)
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-JSI | Jest mocks for all five module names + emulator smoke calling each | JS can call each module in Jest (mocked) and on emulator (smoke). Wave 0 open-folder / edit / save / resume still works. |

## Integration gate (what the next plan may assume)

- One JSI/TurboModule style. No REST, no second RN bridge.
- `NativeBRCore` and `NativeBRCoreFS` names and Wave 0 FS methods remain.
- `NativeBRCoreFS.posixRoot` and `mirrorSync` exist (real mirror is Native/02).
- `NativeBRCorePty.spawn|write|resize|kill` exist (real PTY is Native/03).
- `NativeBRCoreProc.which|execFile` exist for Kotlin-side git/node, not for running EH on Hermes.
- `NativeBRCoreApp` clipboard, share, openExternal, appDirs exist.
- `C-PTY` / `C-MIRROR` DTOs are not published here.
- Fail closed: no `MANAGE_EXTERNAL_STORAGE`; child-of-tree checks stay.

## Out of scope

- POSIX mirror and `MirrorStatusDTO` — `Native/02-saf-posix-mirror.md` (`C-MIRROR`, `G-MIRROR`).
- Real PTY, `PtySpawnDTO`, `PtyEvent` — `Native/03-pty.md` (`C-PTY`, `G-PTY`).
- Integrated terminal UI — `Terminal/01-integrated-terminal.md`.
- `IFileService` wiring — `Core/03-file-service.md`.
- Node sidecar / EH — `Core/06-extension-host.md`.
- Replacing `runCommand` / 8s probe.

## Stop if

Stack change (Expo, Flutter, embedding the desktop workbench DOM), or editing `vendor/vscode` in-tree instead of injection/`patches/`. Stop if a second bridge is added, EH is polyfilled on Hermes, or `MANAGE_EXTERNAL_STORAGE` becomes the file model.
