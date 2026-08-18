---
title: "Settings, themes, keybindings, snippets"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 8
plan_id: Preferences/01-settings-themes
---

# Settings, themes, keybindings, snippets

## Goal

A commuting developer opens a portrait Settings sheet, changes `editor.fontSize`, and the Monaco already in chrome follows C-CFG within one UI frame. Color theme, keybindings, snippets, and Emmet are VS Code registries — not parallel RN stores. Additive on the RN 0.87 host.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`.

## Depends on

- `Core/01-host-kernel.md` (G-HOST-BOOT)
- `Core/04-commands-context.md` (G-CMD)
- `Core/05-configuration-storage.md` (G-CFG)
- `UI/02-editor-surface.md` (G-EDITOR — `{ type: "font", size }` already exists)
- `UI/05-overlays.md` (sheet / overlay chrome)
- `Core/06-extension-host.md` (G-EH) and `Extensions/02-contributes.md` for contributed themes / snippets / Emmet
- Contracts consumed: `C-HOST`, `C-CFG`, `C-CMD`, `C-EDITOR`, `C-EH`

Wave 8 parallel: does not wait on G-TASK / G-TEST.

## Inputs

**C-CFG** (producer: `Core/05-configuration-storage.md`):

```
ConfigScope = "default" | "user" | "workspace"
getConfiguration(section?: string, scope?: ConfigScope): Json
updateConfiguration(key: string, value: Json, scope: ConfigScope): Promise<void>
storageGet / storageSet
```

User file: app-private `user-settings.json`. Workspace file: `{posixRoot}/.brcode/settings.json`. Defaults: VS Code `configurationRegistry`.

**C-EDITOR** — Host → Web `{ type: "font", size: number }`. Gate G-CFG already: `updateConfiguration("editor.fontSize", …)` is observed by C-EDITOR within one UI frame. Today `EditorShell` keeps `fontSize` in React state (`fontUp` / `fontDown`); this plan **binds** that chrome to C-CFG.

**C-CMD** — Settings, Color Theme, Keyboard Shortcuts commands. Palette is a view over `listCommands` + `executeCommand`.

**C-EH** — extension `contributes.themes`, `contributes.snippets`, Emmet. Registries fill when EH is ready; Settings still works offline on user/workspace JSON.

## Outputs

This plan **does not** add a DTO. It **consumes and writes C-CFG**. Wave 8 exit: settings UI writes C-CFG.

- Settings sheet calls `updateConfiguration` / `getConfiguration` only.
- Themes: `workbench.colorTheme` (and related keys already on `IWorkbenchThemeService` / `ThemeSettings`) via C-CFG. Default chrome tokens stay `#1e1e1e` / `#007acc` until a theme says otherwise.
- Keybindings: `IKeybindingService` + user `keybindings.json` in the app-private user dir. Dispatch is C-CMD. No `KeybindingDTO`.
- Snippets: `ISnippetsService`. Completions still `CompletionDTO` on C-EDITOR (Languages wave). No `SnippetDTO`.
- Emmet: existing `contrib/emmet` + built-in extension on EH. No Emmet protocol.

Do not ship `settingsEditor2` / keybindings editor DOM in a WebView.

## Vendor sources

Wrap, do not fork:

- `vendor/vscode/src/vs/workbench/contrib/preferences/browser/preferences.contribution.ts`
- `vendor/vscode/src/vs/platform/configuration/common/configurationRegistry.ts`
- `vendor/vscode/src/vs/workbench/services/themes/common/workbenchThemeService.ts` (`IWorkbenchThemeService`, `ThemeSettings`)
- `vendor/vscode/src/vs/workbench/services/themes/common/themeExtensionPoints.ts`
- `vendor/vscode/src/vs/platform/keybinding/common/keybinding.ts` (`IKeybindingService`)
- `vendor/vscode/src/vs/workbench/contrib/keybindings/browser/keybindings.contribution.ts`
- `vendor/vscode/src/vs/workbench/contrib/snippets/browser/snippets.ts` (`ISnippetsService`)
- `vendor/vscode/src/vs/workbench/contrib/snippets/browser/snippets.contribution.ts`
- `vendor/vscode/src/vs/workbench/contrib/emmet/browser/emmet.contribution.ts`

Injection first. Patch only if a constructor is sealed; name the `patches/` file.

## Acceptance criteria

1. **Given** a folder open, **When** A1 opens Settings (portrait overlay) and sets `editor.fontSize` to `14`, **Then** `updateConfiguration("editor.fontSize", 14, "user")` persists and Monaco receives `{ type: "font", size: 14 }` within one UI frame (G-CFG).
2. **Given** that user setting, **When** A1 uses Increase/Decrease Font Size, **Then** those commands read/write the same C-CFG key (no leftover `useState` as source of truth). Status bar still shows the px size.
3. **Given** a contributed or built-in color theme id, **When** A1 selects it via Settings or the theme command, **Then** `workbench.colorTheme` is written through C-CFG and chrome tokens update; editor stays full width with burger closed.
4. **Given** invalid JSON in `user-settings.json` or a failed `updateConfiguration`, **When** A1 opens Settings or bumps font, **Then** a readable error is shown; last good editor size remains; files are not truncated.
5. **Given** a hardware keyboard, **When** a user keybinding maps to a C-CMD id, **Then** that command runs. Missing `keybindings.json` means VS Code defaults + BRcode portrait commands only.

## Examples of done

- **UI:** Settings sheet, 44 dp rows, VS Code dark default. Font size field / stepper matches the status bar. Theme picker is a list of registry ids (strings), not a new DTO.
- **API:** `getConfiguration("editor")` includes `fontSize: 14` after the write. Workspace scope writes `{posixRoot}/.brcode/settings.json`.
- **Native:** user file on disk under app-private storage; no network. Snippet/Emmet still function when EH is `ready` (Languages G already covers completion).

## Definition of done

- [ ] Acceptance criteria pass
- [ ] No new Host DTO; writes are C-CFG keys only
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-CFG | Jest: `updateConfiguration("editor.fontSize", 14, "user")` | C-EDITOR font message is 14; chrome commands use the same key |
| G-CFG | Emulator API 34+: Settings sheet write | `user-settings.json` (or workspace file) contains `editor.fontSize`; Monaco size matches |

Regression: open folder, edit, save, resume last folder, palette dismiss.

## Integration gate (what the next plan may assume)

- Settings UI is the writer for C-CFG; `editor.fontSize` in chrome is not a parallel store.
- Theme / keybinding / snippet / Emmet data live in VS Code registries.
- UI still does not import `vs/*`.
- Default appearance remains VS Code dark tokens until the user changes theme.
- Settings Sync is not on (Wave 10).

## Out of scope

- Tasks and test explorer (Automation leaves)
- Telemetry default and vendor bump (`Release/01-vendor-and-privacy.md`)
- Settings Sync, profiles beyond what Core/05 already stored
- Desktop Preferences editor DOM, product-icon theme browsers as a second product
- Remote / iOS / chat

## Stop if

Stack change (Expo, Flutter, embedding `workbench.desktop.main` or `settingsEditor2` as the UI), EH on Hermes, `MANAGE_EXTERNAL_STORAGE`, or in-tree vendor edits instead of injection/`patches/`.
