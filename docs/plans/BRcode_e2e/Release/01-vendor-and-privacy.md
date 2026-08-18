---
title: "Vendor bump, patches, privacy, CI"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 8
plan_id: Release/01-vendor-and-privacy
---

# Vendor bump, patches, privacy, CI

## Goal

Maintainers can bump `vendor/vscode`, keep Android injections mergeable via `patches/` only when injection is impossible, ship with telemetry **off by default**, and trust CI that runs Jest plus `assembleDebug`. App version stays `{vscode}-r{n}`. Remote-SSH stays out. Additive on the RN 0.87 host.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`.

## Depends on

- `Core/01-host-kernel.md` (G-HOST-BOOT) so `ITelemetryService` can be injected
- `Core/05-configuration-storage.md` (G-CFG) so `telemetry.telemetryLevel` is a real setting
- Contracts consumed: `C-HOST` (`vscodeVersion`, `revision`), `C-CFG`
- Does **not** wait on G-TASK / G-TEST (Wave 8 parallel)

## Inputs

**C-HOST**

```
HostHandle { ready: boolean, vscodeVersion: string, revision: string }
```

Today: `vscodeVersion` `"1.133.0"`, `revision` `"r1"`, app version `1.133.0-r1`. After a pin bump, both the submodule tag and `HostHandle.vscodeVersion` change together. A BRcode-only change increments `r{n}` and leaves the pin.

**C-CFG** — `TELEMETRY_SETTING_ID` = `telemetry.telemetryLevel` (VS Code). Default value this plan sets: `"off"`. User may raise it later via Settings (`Preferences/01-settings-themes.md`); default remains off on a fresh install.

**Submodule** — `.gitmodules` path `vendor/vscode` → `https://github.com/microsoft/vscode`. Pin is the git tag (now `1.133.0`) until this plan bumps it.

## Outputs

No new DTO. This plan **extends operational policy** around existing contracts:

- **Version:** `{vscode}-r{n}` in `package.json` / Android versionName / `HostHandle` (same string family as Wave 0; git tags may use a `v` prefix).
- **Vendor:** documented bump steps (checkout tag, build, re-apply `patches/`, run Jest + `assembleDebug`). Conflicts land in `patches/` or in `src/core` Android impls — never silent edits inside the submodule working tree committed as “our” VS Code.
- **Telemetry:** `ITelemetryService` is `NullTelemetryService` (`telemetryUtils.ts`) unless the user opts in. `telemetry.telemetryLevel` default `"off"` (`TelemetryLevel.NONE`). No 1DS / Microsoft endpoint in BRcode product config.
- **CI:** PR/main runs **Jest** (`npm test`) **and** `./gradlew assembleDebug` (Android host). Existing typecheck/lint may stay. `submodules: true` (or recursive) so `vendor/vscode` is present.
- **Remote:** `contrib/remote`, `remoteTunnel`, SSH/tunnel stay unregistered (D7). Do not add a Remote activity or install a remote-SSH extension as a product feature.

`extHost.protocol.ts` changes on bump are a **this-plan** concern (re-bind MainThread customers), not a UI rewrite.

## Vendor sources

Read / inject, do not fork:

- `vendor/vscode/src/vs/platform/telemetry/common/telemetry.ts` (`TELEMETRY_SETTING_ID`, `TelemetryLevel`)
- `vendor/vscode/src/vs/platform/telemetry/common/telemetryUtils.ts` (`NullTelemetryService`)
- `vendor/vscode/src/vs/platform/telemetry/common/telemetryService.ts`
- `vendor/vscode/src/vs/workbench/contrib/telemetry/browser/telemetry.contribution.ts`
- `vendor/vscode/src/vs/workbench/contrib/remote/` (must remain unused)
- `vendor/vscode/src/vs/workbench/api/common/extHost.protocol.ts` (diff on bump)

`patches/` is repo-root, git-apply (or documented equivalent) after submodule checkout. Empty dir + README one-liner is enough until the first sealed constructor exists.

## Acceptance criteria

1. **Given** a fresh install, **When** `bootHost()` completes, **Then** `ITelemetryService.telemetryLevel` is `NONE` / config `telemetry.telemetryLevel` is `"off"`; no telemetry HTTP from the app.
2. **Given** the documented bump procedure, **When** a maintainer moves `vendor/vscode` to a newer *released* VS Code tag, **Then** app version becomes `{that tag}-r1` (or keeps pin and bumps `r{n}` if the leaf is a BRcode-only release); `HostHandle` matches; CI still green.
3. **Given** a sealed-constructor conflict, **When** injection cannot win, **Then** the change is a named file under `patches/` with a why-comment in the leaf or patch header — not a committed dirty submodule.
4. **Given** a PR, **When** CI runs, **Then** Jest and `assembleDebug` both run; failure of either fails the PR. Checkout includes the vscode submodule.
5. **Given** the workbench service collection, **When** the app boots, **Then** remote/SSH/tunnel contrib is not registered; no UI to start Remote-SSH.

## Examples of done

- **UI:** About / status can show `1.133.0-r1` (or the new pin). No “Enable Microsoft telemetry” on first run. No Remote window.
- **API:** `bootHost()` → `{ "ready": true, "vscodeVersion": "1.133.0", "revision": "r1" }` (values track the pin). `getConfiguration("telemetry")` default includes `telemetryLevel: "off"`.
- **Native / CI:** `.github/workflows/ci.yml` (or successor) invokes `npm test` and Gradle `assembleDebug`. `git -C vendor/vscode describe --tags` matches `vscodeVersion`. `patches/` exists as the only in-tree vendor mutation path.

## Definition of done

- [ ] Acceptance criteria pass
- [ ] No new Host DTO; C-HOST version fields and C-CFG telemetry key unchanged in name
- [ ] Jest or emulator/CI signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped (privacy default, version)
- [ ] `vendor/vscode` unchanged except via `patches/` (bump is a submodule pointer, not a fork)

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-HOST-BOOT | Jest: service collection | `get(ITelemetryService)` is null/NONE; `HostHandle` version = `{pin}-r{n}` family |
| G-CFG | Jest: defaults | `telemetry.telemetryLevel` is `"off"` before any user write |
| (CI hygiene) | `.github/workflows/ci.yml` | Jest and `assembleDebug` both execute on PR |

Regression: open folder, edit, save, resume last folder, palette dismiss.

## Integration gate (what the next plan may assume)

- Telemetry is off unless the user changes C-CFG.
- Version string family is `{vscode}-r{n}`; one pin at a time.
- Vendor upgrades are this leaf’s procedure; UI does not import `vs/*` after a bump.
- Remote-SSH is not a product surface.
- `patches/` is the documented escape hatch; injection remains the default.

## Out of scope

- Performing a pin bump in the same PR as the first Android IDE unless the user asked
- Play / App Store listing, signing secrets beyond existing `release_android.yml`
- iOS shipping (D10)
- Settings Sync, chat/MCP (Wave 10)
- Marketplace HTTP
- Turning on `contrib/remote`

## Stop if

Stack change (Expo, Flutter, embedding the desktop workbench DOM), EH on Hermes, `MANAGE_EXTERNAL_STORAGE` as the file model, in-tree fork of `vendor/vscode`, or adding Remote-SSH “because desktop has it.”
