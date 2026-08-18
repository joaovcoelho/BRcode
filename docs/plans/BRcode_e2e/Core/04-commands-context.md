---
title: "Commands and context"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 1
plan_id: Core/04-commands-context
---

# Commands and context

## Goal

The portrait command palette becomes a **view** over Host `listCommands()` / `executeCommand` (**C-CMD**). Save is `workbench.action.files.save`, not a second `save` table. Context keys drive enablement. Palette dismiss (scrim / Escape / back) still works.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`.

## Depends on

- `Core/01-host-kernel.md` Done (**G-HOST-BOOT**, **C-HOST**). `ICommandService` is already registered (possibly empty).
- Consumes **C-HOST**.
- **G-CMD** (Wave 1 exit) needs **C-FILE** (`Core/03`) so Save persists the dirty buffer. Implement the command table in this plan; prove Save-via-C-FILE after 03 is Done (same wave, serial after 02+Native/01).

## Inputs

**C-HOST** — `bootHost()` collection; `ICommandService` getter.

Palette today: `src/ui/commands.ts` `EDITOR_COMMANDS` (`save`, `newFile`, `find`, …) and `EditorShell` `id === 'save'` branch. After this plan, that hardcoded table is gone except a **tiny boot set** used before `bootHost()`. Filter helpers may stay; they filter `CommandDTO[]`.

**C-CMD** types (no extras): `CommandDTO { id, title, category? }`, `executeCommand(id, args?)`, `setContext`, `getContext`. `listCommands()` is named in the master plan as the palette source.

Save ID (vendor, do not rename): `SAVE_FILE_COMMAND_ID = 'workbench.action.files.save'` in `vendor/vscode/src/vs/workbench/contrib/files/browser/fileConstants.ts`.

## Outputs

Produces **C-CMD**. Host exposes `listCommands(): CommandDTO[]` + `executeCommand` + context get/set. Palette in `src/ui` (later `UI/05-overlays.md`) only renders that list.

Register Wave 0 actions under vscode-shaped IDs (Save must be `workbench.action.files.save`). Map existing titles so the commuting user still sees “Save”. Handler writes the active dirty file through **C-FILE** (`WriteRequestDTO`) once 03 exists; until then it may call today's write **only** as a bridge, not a second public table.

`setContext` / `getContext` wrap `IContextKeyService`. JSON values only (`Json` from the registry).

## Vendor sources

Inject; do not embed workbench DOM menus:

- `vendor/vscode/src/vs/platform/commands/common/commands.ts` (`ICommandService`, `CommandsRegistry`)
- `vendor/vscode/src/vs/workbench/services/commands/common/commandService.ts`
- `vendor/vscode/src/vs/platform/actions/common/actions.ts`
- `vendor/vscode/src/vs/platform/actions/common/menuService.ts`
- `vendor/vscode/src/vs/platform/contextkey/common/contextkey.ts` (`IContextKeyService`)
- `vendor/vscode/src/vs/platform/contextkey/browser/contextKeyService.ts`
- `vendor/vscode/src/vs/platform/keybinding/common/keybinding.ts` (service exists; custom keymap UI is `Preferences/01-settings-themes.md`)
- `vendor/vscode/src/vs/workbench/contrib/files/browser/fileConstants.ts`
- `vendor/vscode/src/vs/workbench/contrib/files/browser/fileCommands.ts`
- `vendor/vscode/src/vs/workbench/contrib/files/browser/fileActions.ts`

## Acceptance criteria

1. **Given** `bootHost()` completed, **when** the user opens the portrait palette, **then** rows come from `listCommands()` (includes Save titled from vendor label), not `EDITOR_COMMANDS`.
2. **Given** a dirty Monaco buffer, **when** the user runs Save from the palette, **then** `executeCommand("workbench.action.files.save")` runs and the file is persisted via **C-FILE**.
3. **Given** palette open, **when** the user taps scrim / hardware back / Escape, **then** it dismisses (Wave 0 regression).
4. **Given** unknown `id`, **when** `executeCommand` is called, **then** it fails closed (no throw into RN redbox; typed/log error).
5. **Given** `setContext("editorDirty", true)`, **when** `getContext("editorDirty")` is read, **then** it returns that JSON value.

## Examples of done

- **UI:** Portrait palette list still filters by title; Save still saves; 44 dp rows.
- **API:** `executeCommand("workbench.action.files.save")` → dirty flag clears after successful **C-FILE** write.
- **Native:** Same SAF/posix file bytes as today's Save.

## Definition of done

- [ ] Acceptance criteria pass
- [ ] Published outputs match **C-CMD** (Save id exact)
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-CMD | Jest execute Save + emulator palette Save | `executeCommand("workbench.action.files.save")` saves the active dirty file via **C-FILE** |

## Integration gate (what the next plan may assume)

- One command table: **C-CMD**. Extensions later contribute the same way (`Core/06` / `Extensions/02`).
- Palette / `UI/05` is a view. No second hardcoded command module after boot.
- Save always means `workbench.action.files.save`.
- Context keys are readable by menus and later EH `vscode.commands`.

## Out of scope

Keybinding settings UI (`Preferences/01`). Overlay chrome redesign (`UI/05`). EH `MainThreadCommands` fill (`Core/06`). New File / Find behavior changes (keep Wave 0; just route through commands).

## Stop if

Expo/Flutter; embedding desktop workbench DOM; in-tree vendor edits; keeping a parallel `EDITOR_COMMANDS` table after boot; UI importing `vs/*`.
