---
title: "Configuration and storage"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 1
plan_id: Core/05-configuration-storage
---

# Configuration and storage

## Goal

A commuting developer’s `editor.fontSize` (and other registered settings) round-trip through **C-CFG**: workspace `{posixRoot}/.brcode/settings.json`, app-private user `user-settings.json`, defaults from VS Code `configurationRegistry`. Portrait Monaco already understands `{ type: "font", size }` — changing config is observed within one UI frame without a new protocol.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`.

## Depends on

- `Core/01-host-kernel.md` Done (**G-HOST-BOOT**, **C-HOST**).
- Consumes **C-HOST**. Workspace file path needs **C-URI** `posixRoot` when a folder is open (`Core/02` is Wave 1 parallel; user scope must work even before a folder).
- **G-CFG** observation uses existing Monaco `font` message (`src/ui/monaco/protocol.ts`), not a new C-EDITOR field. Full **C-EDITOR** diagnostics/completions are `UI/02-editor-surface.md` (Wave 2).

## Inputs

**C-HOST** — InstantiationService to register configuration + storage.

**C-URI** (when folder open) — `posixRoot` for workspace settings path `{posixRoot}/.brcode/settings.json`.

**C-CFG** types (registry only):

```
ConfigScope = "default" | "user" | "workspace"
getConfiguration(section?, scope?): Json
updateConfiguration(key, value, scope)
storageGet(key, scope: "app" | "workspace"): Json | null
storageSet(key, value, scope)
```

Existing editor font: `EditorShell` local `fontSize` + Host→Web `{ type: "font", size: number }`. This plan sources size from `getConfiguration("editor.fontSize")` after updates.

## Outputs

Produces **C-CFG**.

- **default:** `configurationRegistry` (vendor), including `editor.fontSize`.
- **user:** app-private `user-settings.json` (not in the SAF tree).
- **workspace:** `{posixRoot}/.brcode/settings.json`.

`storageGet` / `storageSet` persist opaque JSON (`app` vs `workspace`). Do not invent extra DTO fields. `.brcode/` is also the future extensions dir parent (`Core/06`); this plan only creates settings/state files.

`updateConfiguration("editor.fontSize", …)` must be visible to the editor surface within one frame (existing `font` message). That is **G-CFG** as specified (“observed by C-EDITOR”).

## Vendor sources

Inject Android file/storage backends; do not fork:

- `vendor/vscode/src/vs/platform/configuration/common/configuration.ts` (`IConfigurationService`)
- `vendor/vscode/src/vs/platform/configuration/common/configurationRegistry.ts`
- `vendor/vscode/src/vs/platform/configuration/common/configurationService.ts`
- `vendor/vscode/src/vs/platform/configuration/common/configurationModels.ts`
- `vendor/vscode/src/vs/workbench/services/configuration/common/configuration.ts`
- `vendor/vscode/src/vs/workbench/services/configuration/common/configurationEditing.ts`
- `vendor/vscode/src/vs/workbench/services/configuration/common/jsonEditingService.ts`
- `vendor/vscode/src/vs/platform/storage/common/storage.ts` (`IStorageService`)
- `vendor/vscode/src/vs/platform/storage/common/storageService.ts`
- `vendor/vscode/src/vs/workbench/services/storage/browser/storageService.ts`
- `vendor/vscode/src/vs/platform/state/node/` (state DB shape; persist via app-private files, not Electron)
- `vendor/vscode/src/vs/platform/userDataProfile/common/userDataProfile.ts`
- `vendor/vscode/src/vs/editor/common/config/editorOptions.ts`
- `vendor/vscode/src/vs/editor/common/config/editorConfigurationSchema.ts`

Writes go through **C-FILE** when 03 is live; user file may use app-private posix from **C-NATIVE**.

## Acceptance criteria

1. **Given** boot, **when** `getConfiguration("editor.fontSize")` is called with no files, **then** the registry default is returned (`ConfigScope` `"default"`).
2. **Given** a folder with `posixRoot`, **when** `updateConfiguration("editor.fontSize", 18, "workspace")`, **then** `{posixRoot}/.brcode/settings.json` contains that key and Monaco receives `{ type: "font", size: 18 }` within one frame.
3. **Given** user scope, **when** `updateConfiguration` uses `"user"`, **then** app-private `user-settings.json` updates and workspace file is untouched.
4. **Given** malformed JSON in settings, **when** the Host reads it, **then** it fails closed to defaults + log; app does not crash.
5. **Given** `storageSet("x", 1, "app")`, **when** process restarts (Jest recreate), **then** `storageGet("x", "app")` returns `1`.

## Examples of done

- **UI:** Portrait font-up still works; palette/settings path that calls `updateConfiguration` changes Monaco size immediately.
- **API:** `getConfiguration("editor")` JSON includes `fontSize: 18` after workspace update.
- **Native:** Files exist: app-private `user-settings.json`; `{posixRoot}/.brcode/settings.json`.

## Definition of done

- [ ] Acceptance criteria pass
- [ ] Published outputs match **C-CFG** (scopes exact)
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-CFG | Jest settings round-trip; emulator font | `updateConfiguration` on `editor.fontSize` observed by the editor (`font` message) within one UI frame |

## Integration gate (what the next plan may assume)

- `getConfiguration` / `updateConfiguration` / storage APIs exist on the Host facade.
- Workspace settings live under `posixRoot/.brcode/`. User settings are app-private.
- `UI/02` / `Preferences/01` consume **C-CFG**; they do not invent another settings file.
- EH (`Core/06`) will read the same configuration service via MainThread later.

## Out of scope

Settings UI / themes (`Preferences/01`). Settings Sync (Wave 10). Telemetry (`Release/01`). Extension `contributes.configuration` (`Extensions/02`). Inventing C-EDITOR messages beyond existing `font`.

## Stop if

Expo/Flutter; embedding desktop workbench DOM; in-tree vendor edits; storing settings only in React state; UI importing `vs/*`.
