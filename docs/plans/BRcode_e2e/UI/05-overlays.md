---
title: "Overlays (palette, quick open, prompts)"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 2
plan_id: UI/05-overlays
---

# Overlays (palette, quick open, prompts)

## Goal

A commuting developer still uses the shipped command palette, Go to File, search-in-files, and name prompts (new/rename/copy/goto). The palette becomes a **view** over **C-CMD** (`listCommands()` + `executeCommand`) instead of a second hardcoded table, except a tiny boot set before `bootHost()`. Dismiss stays: **scrim**, **Escape**, **Android back**. Additive on `EditorShell.tsx` / `src/ui/commands.ts`. No `vs/*` in UI.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`.

## Depends on

- Wave 1 `Core/04-commands-context.md` Done (**G-CMD**, **C-CMD**). Also `Core/01-host-kernel.md` so `bootHost()` exists.
- Inside Wave 2 this plan is parallel with `UI/01-portrait-workbench.md` and `UI/02-editor-surface.md` (does not wait for G-LAYOUT).
- Contracts consumed: **C-CMD**. Search overlay keeps current behavior until `Workspace/03-search.md` (C-SEARCH).
- Substrate: Modals in `EditorShell.tsx` (`paletteOpen`, `quickOpen`, `searchOpen`, `nameKind`) with `onRequestClose`, scrim `Pressable`, `onEscapeKey`.

## Inputs

From **C-CMD** (frozen registry):

```
CommandDTO {
  id: string                   // e.g. "workbench.action.files.save"
  title: string
  category?: string
}

executeCommand(id: string, args?: Json[]): Promise<Json | void>

setContext(key: string, value: Json): void
getContext(key: string): Json
```

Master-plan C-CMD also names `listCommands()` as the palette data source. Use that; do not invent another command list DTO.

G-CMD to preserve: `executeCommand("workbench.action.files.save")` saves the active dirty file via C-FILE.

Quick open, search-in-files, and name prompts are existing UI; they may call `executeCommand` when an id already exists, but must not add overlay-specific wire fields.

## Outputs

Does not produce a new contract. Extends **C-CMD** consumption in UI:

- Palette lists `CommandDTO` from `listCommands()`, filter-as-today, runs `executeCommand(id)`.
- After this leaf, do not keep a second hardcoded command table except a tiny boot set used before `bootHost()`.
- Dismiss for palette / quick open / search / name prompts: scrim tap, Escape, Android back (`Modal.onRequestClose`). No new dismiss protocol.
- `setContext` / `getContext` may be used if Core already keys them; do not invent context keys in this leaf.

Overlays remain RN Modals, not `workbench.quickinput` DOM.

## Vendor sources

Behavior mapping only. Do not load quick-input UI into the WebView. No `patches/` expected.

- `vendor/vscode/src/vs/platform/quickinput/common/quickInput.ts`
- `vendor/vscode/src/vs/platform/quickinput/browser/quickInput.ts`
- `vendor/vscode/src/vs/workbench/contrib/quickaccess/browser/commandsQuickAccess.ts`
- `vendor/vscode/src/vs/workbench/contrib/search/browser/anythingQuickAccess.ts`
- `vendor/vscode/src/vs/platform/commands/common/commands.ts`

## Acceptance criteria

1. **Given** Host is booted, **when** the user opens the palette and picks Save, **then** that item came from `listCommands()` / `CommandDTO` and `executeCommand("workbench.action.files.save")` saves the dirty file (G-CMD).
2. **Given** palette, quick open, search-in-files, or a name prompt is open, **when** the user taps the scrim, presses Escape, or uses Android back, **then** the overlay closes and the editor session continues.
3. **Given** Go to File and Search in Files, **when** the user runs them, **then** they still filter/open hits as today (C-SEARCH not required).
4. **Given** `bootHost()` has not completed, **when** chrome must still offer a command, **then** only the tiny boot set is used; after boot the palette is C-CMD-backed.
5. **Failure:** **Given** `executeCommand` rejects, **when** the user ran a palette item, **then** the overlay can close or stay with an error; the dirty buffer is not silently discarded; the app does not crash.

## Examples of done

- **UI:** Palette looks like today’s card; entries include Save with a `CommandDTO.title`. Scrim / Escape / back dismiss. Quick open, search, and rename prompts still appear and dismiss the same way.
- **API:** Palette row is a `CommandDTO` (`id`, `title`, optional `category`). Running Save is `executeCommand("workbench.action.files.save")` with no extra palette JSON. Filter remains a view over that list.
- **Native:** No new TurboModule. Android back closes the Modal (`onRequestClose`). `vendor/vscode` unchanged. `src/ui` does not import `vs/*`.

## Definition of done

- [ ] Acceptance criteria pass
- [ ] Published outputs match the named contracts (no silent field rename)
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`
- [ ] Wave 0 overlay flows still work; G-CMD Save still works
- [ ] Hardcoded `EDITOR_COMMANDS` is not a second table after boot (boot set only)

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-CMD (consumer) | Jest: palette list from `listCommands` + emulator dismiss | Save routes through `executeCommand("workbench.action.files.save")`. Scrim, Escape, and Android back dismiss palette (and the other three overlays). |

Wave 2 exit: palette still works (master). This leaf does not add G-LAYOUT/G-EDITOR work.

## Integration gate (what the next plan may assume)

- Palette is the C-CMD view. Extensions later contribute via the same `listCommands()` (Wave 4+ EH); UI does not grow a third table.
- Dismiss triad (scrim / Escape / back) is an invariant for these overlays on every later wave.
- Quick open + search overlay remain until `Workspace/03-search.md` replaces the scan with C-SEARCH **without** dropping dismiss behavior.
- Name prompts remain the create/rename/copy/goto UI until a later Host dialog API exists (not invented here).

## Out of scope

- Implementing `ICommandService` — `Core/04-commands-context.md` (must already be Done).
- C-SEARCH / search view — `Workspace/03-search.md`. Keybinding UI — `Preferences/01-settings-themes.md`.
- Layout parts, activity placeholders, panel tabs — `UI/01`, `UI/03`, `UI/04`.
- Quick-input DOM from vendor; peek / notifications / chat.

## Stop if

Stack change (Expo, Flutter, embedding the desktop workbench DOM), or editing `vendor/vscode` in-tree instead of injection/`patches/`. Stop if palette bypasses C-CMD after boot with a parallel command table, or if scrim / Escape / Android back no longer dismiss overlays.
