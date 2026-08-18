---
title: "Extension contributes and activation"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 7
plan_id: Extensions/02-contributes
---

# Extension contributes and activation

## Goal

A commuting developer’s installed (or built-in) extension actually *does* something: activation events fire, and `contributes` for **commands**, **languages**, **views**, and **configuration** show up in the palette, language features, sidebar, and settings — the same registries desktop VS Code uses. Additive on the RN 0.87 host. No new contribute kinds.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`.

## Depends on

- `Core/06-extension-host.md` Done (`G-EH`). Manifest scan + RPC customers exist; unimplemented points still `NotImplemented`.
- `Core/04-commands-context.md` Done (`G-CMD`). Palette is `listCommands` + `executeCommand`.
- `Core/05-configuration-storage.md` Done (`G-CFG`). `configurationRegistry` is live.
- `Languages/01-language-features.md` Done. `contributes.languages` must reach existing language feature Host APIs, not a parallel LSP.
- `UI/01-portrait-workbench.md` / `UI/03-activity-sidebar.md` Done. Contributed views land in the portrait sidebar, not a new chrome.
- Contracts consumed: `C-EH`, `C-CMD`, `C-CFG`, `C-EXT` (`ExtensionDTO.id` / `enablement` / `location` — producer `Extensions/01-management.md`; built-ins may be wired if 01 is still in parallel), `C-UI-LAYOUT`, `C-EDITOR` (language ids already used by Monaco).

Runs **in parallel** with `Extensions/01-management.md` and `Webview/01-webview-custom-editor.md`. Custom-editor / webview contribute *hosts* are `Webview/01`; this leaf only registers the manifest points vscode already has.

## Inputs

- `C-EH` `ExtHostStatusDTO.state === "ready"`; extension descriptions from `extensionsDir` + built-ins. Activation uses vscode `activationEvents` plus `ImplicitActivationEvents` — do not invent event names.
- `C-EXT` `ExtensionDTO.enablement === "enabled"` (disabled → no activate, contributes still scanned as vscode does).
- `C-CMD` `CommandDTO { id, title, category? }` — `contributes.commands` must appear in `listCommands()`.
- `C-CFG` `getConfiguration` / `updateConfiguration` — `contributes.configuration` keys join the existing registry; values remain `Json`.
- Language features already on the Host from Wave 5 (`C-EDITOR` completions/diagnostics). This plan maps `contributes.languages` / grammars onto those, not new DTOs.
- Views: vscode `views` / `viewsContainers` extension points. UI identity stays `ActivityId` + sidebar; do not add a ViewDTO.

## Outputs

**Extends `C-EXT`** (manifest half). Does **not** add fields to `ExtensionDTO`. After this plan:

- `contributes.commands` → `C-CMD` (`CommandDTO` / `executeCommand`).
- `contributes.configuration` → `C-CFG`.
- `contributes.languages` → existing language + `C-EDITOR` path via EH (`MainThreadLanguageFeatures` / `MainThreadLanguages`).
- `contributes.views` → portrait sidebar through vscode `viewsExtensionPoint` (Host still speaks `C-UI-LAYOUT`, not `vs/*`).

Activation: enabled extension + matching event ⇒ EH activate. No new activation DTO. Kinds **not** in {commands, languages, views, configuration} stay unregistered / `NotImplemented` (including notebooks, chat, MCP).

## Vendor sources

- `vendor/vscode/src/vs/workbench/services/extensions/common/extensionsRegistry.ts`
- `vendor/vscode/src/vs/platform/extensionManagement/common/implicitActivationEvents.ts`
- `vendor/vscode/src/vs/platform/extensions/common/extensions.ts`
- `vendor/vscode/src/vs/workbench/api/browser/mainThreadCommands.ts`
- `vendor/vscode/src/vs/workbench/api/browser/mainThreadConfiguration.ts`
- `vendor/vscode/src/vs/workbench/api/browser/mainThreadLanguages.ts`
- `vendor/vscode/src/vs/workbench/api/browser/mainThreadLanguageFeatures.ts`
- `vendor/vscode/src/vs/workbench/api/browser/viewsExtensionPoint.ts`
- `vendor/vscode/src/vs/workbench/api/common/extHostExtensionService.ts`

Inject. Do not fork manifests or add BRcode-only contribute keys.

## Acceptance criteria

1. **Given** an enabled fixture with `contributes.commands`, **When** it activates, **Then** `listCommands()` includes that `CommandDTO.id` and `executeCommand` runs the EH handler.
2. **Given** `contributes.configuration`, **When** A1 `updateConfiguration` on that key, **Then** `getConfiguration` returns it (`C-CFG`); editor settings still observe `G-CFG`.
3. **Given** `contributes.languages` for a fixture language id, **When** A1 opens a matching file, **Then** Wave 5 language features apply; no second language table in UI.
4. **Given** `contributes.views`, **When** A1 opens the target activity/sidebar, **Then** the contributed view is reachable one-handed (44 dp); unknown contribute keys do not crash boot (failure path).
5. **Given** `activationEvents` that do not match, **When** the folder opens, **Then** the extension does not activate until the event (e.g. command or language) fires.

## Examples of done

- UI: palette shows the fixture command title; settings contain its config key; optional sidebar view when that activity is selected.
- API: `CommandDTO` `{ "id": "brcode.fixture.hello", "title": "Hello", "category": "Fixture" }` from `listCommands()`; `getConfiguration("fixture")` returns contributed defaults then user overlay.
- Native: EH log `activating extension brcode.fixture` on the event; disabled `ExtensionDTO` does not activate.

## Definition of done

- [ ] Acceptance criteria pass
- [ ] Published outputs match `C-EXT` / `C-CMD` / `C-CFG` (no silent field rename; no new contribute kinds)
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-EXT | Emulator: fixture vsix (or built-in stand-in) with command + config | After reload, command in palette; config round-trips C-CFG; EH activated on event |
| G-EXT | Jest: extensionsRegistry handlers for commands/languages/views/configuration | Four kinds register; an unknown kind is ignored / `NotImplemented` |

## Integration gate (what the next plan may assume)

- Command, language, view, and configuration contributes use C-CMD / language Host / C-UI-LAYOUT / C-CFG. No BRcode-only manifest schema.
- Disabled extensions do not activate. Unknown contribute kinds fail closed.
- `Webview/01` may assume `customEditors` / webview APIs still need its host; this leaf must not invent `C-WV` fields.
- Tasks/testing contributes wait for Wave 8 (`C-TASK` / `C-TEST`).

## Out of scope

New contribute kinds (notebooks, comments, chat, MCP, menus beyond what C-CMD already surfaces). Marketplace HTTP (`01-management` later). Webview HTML host (`Webview/01-webview-custom-editor.md`). Keybinding UI (`Preferences/01-settings-themes.md`). Themes/snippets as a product surface (Wave 8) except as existing C-CFG keys.

## Stop if

Stack change (Expo, Flutter, embedding the desktop workbench DOM), or editing `vendor/vscode` in-tree instead of injection/`patches/`. Stop if a new contribute kind or Host DTO is added without a master-plan registry edit, or if UI imports `vs/*` to read `package.json` contributes.
