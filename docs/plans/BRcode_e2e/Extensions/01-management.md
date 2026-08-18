---
title: "Extension install and enablement"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 7
plan_id: Extensions/01-management
---

# Extension install and enablement

## Goal

A commuting developer installs a local `.vsix` into the workspace extensions directory, sees it on the portrait Extensions activity, and after reload the Extension Host activates it — offline, no marketplace required. Additive on the RN 0.87 host: existing edit/git/debug flows stay up; this plan only owns install, list, and enablement.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`.

## Depends on

- `Core/06-extension-host.md` Done (`G-EH`). Sidecar already starts with `ExtHostStartDTO.extensionsDir`.
- `Core/05-configuration-storage.md` Done (`G-CFG`). Enablement persists via `storageSet` / profile state, not a new store.
- `Native/02-saf-posix-mirror.md` Done (`G-MIRROR`). `extensionsDir` is a `file://` path under `posixRoot` (`.brcode/ext`).
- `UI/01-portrait-workbench.md` Done (`G-LAYOUT`). `ActivityId` includes `"extensions"`.
- `UI/03-activity-sidebar.md` Done. Extensions list in the drawer.
- `Core/02-uri-workspace.md` (`G-URI`), `Core/04-commands-context.md` (`G-CMD`).
- Wave 6 exit (`G-SCM` ∧ `G-DEBUG`) so install cannot regress git/debug.
- Contracts consumed: `C-EH`, `C-URI`, `C-CFG`, `C-CMD`, `C-UI-LAYOUT`, `C-FILE` (vsix is a file on `posixRoot` or app storage).

Runs **in parallel** with `Extensions/02-contributes.md` and `Webview/01-webview-custom-editor.md` (no intra-wave Depends-on).

## Inputs

- `C-EH` `ExtHostStartDTO.extensionsDir` (`file://` … `/.brcode/ext`); `ExtHostStatusDTO` after install/reload.
- `C-URI` `WorkspaceIdentity.posixRoot` — install target is under this tree (or the app-private dir the Host already bound as `extensionsDir` at boot). Never unpack a vsix onto a `brcode-saf:` URI.
- `C-CFG` `storageGet` / `storageSet` scope `"app"` | `"workspace"` for enablement.
- `C-CMD` install / reload / enable commands already registered by vscode extension management — palette is a view, not a second table.
- `C-UI-LAYOUT` `activeActivity === "extensions"`.
- `installExtension(vsixPath: string)` argument is a `file://` path the Host can `stat` via C-FILE or `NativeBRCoreProc`.

## Outputs

Produces **`C-EXT`** (install/enablement half). Downstream plans may depend only on:

```
ExtensionId = string                 // "publisher.name"
ExtensionDTO { id, version, name, enablement: "enabled"|"disabled", location }
installExtension(vsixPath: string): Promise<ExtensionDTO>
setEnablement(id, enablement): Promise<void>
```

Marketplace HTTP is **not** an output. Do not add gallery, rating, or query DTOs. `Extensions/02-contributes.md` extends how a listed `ExtensionDTO` contributes; it must not rename these fields.

## Vendor sources

- `vendor/vscode/src/vs/platform/extensionManagement/common/extensionManagement.ts`
- `vendor/vscode/src/vs/platform/extensionManagement/node/extensionManagementService.ts` — vsix unpack (Node sidecar / Host-adjacent Node, not Hermes).
- `vendor/vscode/src/vs/platform/extensionManagement/common/extensionEnablementService.ts`
- `vendor/vscode/src/vs/platform/extensionManagement/common/extensionsScannerService.ts`
- `vendor/vscode/src/vs/workbench/services/extensionManagement/common/extensionManagementService.ts`
- `vendor/vscode/src/vs/workbench/contrib/extensions/` — viewlet; RN UI is a DTO list, not the desktop DOM.
- `vendor/vscode/src/vs/workbench/api/browser/mainThreadExtensionService.ts`

Inject; do not copy Electron gallery services. Patch only if a constructor is sealed.

## Acceptance criteria

1. **Given** a fixture `.vsix` on device storage, **When** A1 installs via `installExtension`, **Then** `ExtensionDTO.location` is under `extensionsDir` and the Extensions activity lists `id` / `name` / `version`.
2. **Given** that install, **When** EH reloads, **Then** `ExtHostStatusDTO.state === "ready"` and the extension activates (G-EXT).
3. **Given** an enabled fixture, **When** A1 calls `setEnablement(id, "disabled")` and reloads, **Then** it stays listed with `enablement: "disabled"` and does not activate.
4. **Given** a corrupt / unsigned-as-unsupported / path-escape vsix, **When** A1 installs, **Then** install rejects; `extensionsDir` is unchanged; no write outside `posixRoot` / `extensionsDir` (failure path).
5. **Given** portrait Extensions activity, **When** the list is open, **Then** 44 dp rows; editor full width when the drawer is closed; open-folder / save / SCM / debug still work.

## Examples of done

- UI: portrait, activity **extensions**; one fixture row (name, version, enabled).
- API: `installExtension("file:///…/fixture.vsix")` → `{ "id": "brcode.fixture", "version": "1.0.0", "name": "Fixture", "enablement": "enabled", "location": "file:///…/.brcode/ext/brcode.fixture-1.0.0" }`.
- Native: unpacked `package.json` under `extensionsDir`; sidecar log shows activation after reload; no HTTP.

## Definition of done

- [ ] Acceptance criteria pass
- [ ] Published outputs match `C-EXT` (no silent field rename)
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-EXT | Emulator API 34+: install fixture `.vsix`; reload EH | Row in Extensions activity; EH activates it |
| G-EXT | Jest: unpack + `ExtensionDTO` mapping | `installExtension` returns contract fields; bad vsix rejects |

## Integration gate (what the next plan may assume)

- Local vsix install writes under `extensionsDir`. `ExtensionDTO` is the UI list item.
- Enablement survives process death via C-CFG storage. Disabled extensions do not activate.
- Gallery HTTP may still be absent (D6). `02-contributes` and `Webview/01` consume `C-EXT` + `C-EH`, not a marketplace.
- Child-of-`extensionsDir` / child-of-`posixRoot` unpack stays fail-closed.

## Out of scope

Marketplace query/download (optional later HTTP; not this leaf). Contribute-point wiring (`Extensions/02-contributes.md`). Webview / custom editor host (`Webview/01-webview-custom-editor.md`). Recommended extensions, signatures as a product feature, Settings Sync (Wave 10).

## Stop if

Stack change (Expo, Flutter, embedding the desktop workbench DOM), or editing `vendor/vscode` in-tree instead of injection/`patches/`. Stop if install is implemented as unzip-in-Hermes that bypasses vscode extensionManagement, or if Marketplace HTTP is treated as required for G-EXT.
