---
title: "Host kernel"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 1
plan_id: Core/01-host-kernel
---

# Host kernel

## Goal

A commuting developer launches BRcode on a portrait phone and the RN 0.87 host boots a real VS Code `InstantiationService` collection (log + lifecycle + command stub) instead of a ping-only stub. Open-folder, Monaco edit, and Save keep working. UI still talks Host APIs only.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`.

## Depends on

- Wave 0 shipped host (`android/`, `App.tsx`, `src/services/HeadlessHost.ts`, `NativeBRCore`).
- No prior Core contracts.

## Inputs

**C-HOST** (this plan also produces it). Today's ping-only `boot()` in `src/services/HeadlessHost.ts` returns `{ok, architecture}` via `NativeBRCore.getArchitecture()` (`specs/NativeBRCore.ts`). `EditorShell` does not call `boot()`; `App.tsx` must start calling `bootHost()`. Keep that JSI ping as a health check **inside** boot. Do not add fields to `HostHandle`.

## Outputs

Produces **C-HOST**:

```
HostHandle { ready: boolean; vscodeVersion: string; revision: string }
bootHost(): Promise<HostHandle>
disposeHost(): Promise<void>
```

`vscodeVersion` is `"1.133.0"`; `revision` is `"r1"` (app `1.133.0-r1`). Facade lives under `src/host` (DTOs/command IDs). Collection lives under `src/core`. After `ready: true`, `IInstantiationService.get(ILogService)` and `get(ICommandService)` succeed. `createFileService()` stays until `Core/03`.

## Vendor sources

Do not fork; inject Android implementations on `ServiceCollection`:

- `vendor/vscode/src/vs/platform/instantiation/common/instantiation.ts` (`IInstantiationService`)
- `vendor/vscode/src/vs/platform/instantiation/common/instantiationService.ts`
- `vendor/vscode/src/vs/platform/instantiation/common/serviceCollection.ts`
- `vendor/vscode/src/vs/platform/log/common/log.ts` (`ILogService`)
- `vendor/vscode/src/vs/platform/log/common/logService.ts` (`LogService`)
- `vendor/vscode/src/vs/platform/lifecycle/common/lifecycle.ts`
- `vendor/vscode/src/vs/workbench/services/lifecycle/common/lifecycle.ts` (`ILifecycleService`)
- `vendor/vscode/src/vs/workbench/services/lifecycle/browser/lifecycleService.ts`
- `vendor/vscode/src/vs/platform/commands/common/commands.ts` (`ICommandService`, `CommandsRegistry`)
- `vendor/vscode/src/vs/workbench/services/commands/common/commandService.ts`
- `vendor/vscode/src/vs/platform/registry/common/platform.ts`
- `vendor/vscode/src/vs/platform/product/common/productService.ts` (pin `1.133.0`)

`ICommandService` may be empty until `Core/04`; it must still be `get`-able for **G-HOST-BOOT**.

## Acceptance criteria

1. **Given** a portrait API 34 emulator, **when** the app launches, **then** `App.tsx` awaits `bootHost()` once and chrome paints (`#1e1e1e`) only after `HostHandle.ready === true`.
2. **Given** boot, **when** Core asks InstantiationService for `ILogService` and `ICommandService`, **then** both resolve (Jest).
3. **Given** boot, **when** `NativeBRCore.getArchitecture()` is mocked to throw, **then** `bootHost()` rejects, `ready` is not published, and Open folder is not shown.
4. **Given** a granted SAF folder from Wave 0, **when** the user relaunches, **then** last-folder resume, tree, Monaco, and Save still work (additive).
5. **Given** `disposeHost()`, **when** called after boot, **then** a later `bootHost()` can start a fresh collection (tests).

## Examples of done

- **UI:** Portrait launch: dark full-width editor chrome after boot; no extra boot spinner strip.
- **API:** `bootHost()` → `{ "ready": true, "vscodeVersion": "1.133.0", "revision": "r1" }`.
- **Native:** Boot still calls `NativeBRCore.getArchitecture()` once (existing HeadlessHost test shape).

## Definition of done

- [ ] Acceptance criteria pass
- [ ] Published outputs match **C-HOST** (no silent field rename)
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-HOST-BOOT | Jest on `bootHost()` + InstantiationService `get(ILogService)` / `get(ICommandService)`; emulator launch | Promise resolves `ready=true`; both services resolve; ping still invoked inside boot |

## Integration gate (what the next plan may assume)

- `bootHost()` / `disposeHost()` exist on the Host facade; UI never imports `vs/*`.
- InstantiationService is the only service locator; later plans **register** Android impls, they do not new up a second container.
- `ILogService` and `ICommandService` are registered. Command table fill is `Core/04`.
- Wave 0 SAF + Monaco + palette remain user-visible.

## Out of scope

URI identity (`Core/02`, **C-URI**). `IFileService` (`Core/03`). Palette/`listCommands` (`Core/04`). Settings (`Core/05`). Extension Host (`Core/06`, Wave 4). JSI expansion (`Native/01-jsi-surface.md`). POSIX mirror (`Native/02`). Portrait workbench parts (`UI/01`).

## Stop if

Expo/Flutter; embedding `workbench.html` / `workbench.desktop.main.ts` as UI; editing `vendor/vscode` in-tree instead of injection/`patches/`; dropping the `NativeBRCore` ping; UI importing `vs/*`.
