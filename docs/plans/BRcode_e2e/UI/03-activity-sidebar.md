---
title: "Activity bar and sidebar host"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 2
plan_id: UI/03-activity-sidebar
---

# Activity bar and sidebar host

## Goal

A commuting developer switches **explorer / search / scm / debug / extensions** from the portrait activity bar. The sidebar drawer is a **host** for those views: explorer keeps the shipped file tree; the other four are empty placeholders until their waves. One-handed, 44 dp targets. Additive on `EditorShell.tsx` after layout parts exist. No `vs/*` in UI.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`.

## Depends on

- `UI/01-portrait-workbench.md` Done (**G-LAYOUT**). This leaf is *after* layout inside Wave 2; it is parallel with `UI/04-panel.md`.
- Contracts consumed: **C-UI-LAYOUT** (`PartId`, `LayoutDTO`, `ActivityId`).
- Substrate: burger → explorer drawer + `FileTree`. Do not remove that path.

## Inputs

From **C-UI-LAYOUT** (read and update; no new fields):

- `LayoutDTO.orientation` — `"portrait"` | `"landscape"`
- `LayoutDTO.sidebarOpen`
- `LayoutDTO.activeActivity` — `ActivityId` = `"explorer" | "search" | "scm" | "debug" | "extensions"`
- `PartId` `"activity"` and `"sidebar"` — where the bar and drawer live

Title/status/editor/panel parts are owned by UI/01 and UI/04; this leaf only switches activity + drawer body. Do not require C-SEARCH, C-SCM, C-DEBUG, or C-EXT payloads yet.

## Outputs

Extends **C-UI-LAYOUT** usage only. Does not produce a new contract and must not add activity-view DTOs.

Invariants this leaf publishes:

- Every `ActivityId` is selectable from the activity part.
- Selecting an id sets `LayoutDTO.activeActivity` and opens the sidebar (`sidebarOpen: true`) unless the user is toggling the already-active explorer closed (burger-equivalent dismiss still allowed).
- Drawer body is a host: `explorer` continues to render the existing tree; `search` | `scm` | `debug` | `extensions` render a placeholder labeled with that id until the owning wave replaces the placeholder in place.
- Landscape may keep the sidebar open at ≤ 36% width (UI/01 rule); this leaf does not change that clamp.

Downstream: `Workspace/01-explorer-editors.md`, `Workspace/03-search.md`, `SCM/01-git.md`, `Debug/01-debug-session.md`, `Extensions/01-management.md` replace placeholders without renaming `ActivityId`.

## Vendor sources

RN hosts mapped to viewlet ids. Do not instantiate these in Hermes. No `patches/` expected.

- `vendor/vscode/src/vs/workbench/common/views.ts`
- `vendor/vscode/src/vs/workbench/browser/parts/views/viewPaneContainer.ts`
- `vendor/vscode/src/vs/workbench/browser/parts/activitybar/activitybarPart.ts`
- `vendor/vscode/src/vs/workbench/browser/parts/sidebar/sidebarPart.ts`
- `vendor/vscode/src/vs/workbench/contrib/files/browser/explorerViewlet.ts`
- `vendor/vscode/src/vs/workbench/contrib/search/browser/searchView.ts`
- `vendor/vscode/src/vs/workbench/contrib/scm/browser/scmViewPane.ts`
- `vendor/vscode/src/vs/workbench/contrib/debug/browser/debugViewlet.ts`
- `vendor/vscode/src/vs/workbench/contrib/extensions/browser/extensionsViewlet.ts`

## Acceptance criteria

1. **Given** G-LAYOUT in portrait, **when** the user taps explorer on the activity bar (or the mapped burger), **then** `activeActivity` is `"explorer"`, the drawer shows the existing file tree, and opening a file still loads Monaco.
2. **Given** the other four ids, **when** the user selects search, scm, debug, or extensions, **then** the drawer host shows a placeholder for that `ActivityId` (no fake git/debug/extension lists) and `LayoutDTO.activeActivity` matches.
3. **Given** the sidebar open, **when** the user dismisses it (scrim / back, same as today’s drawer), **then** `sidebarOpen` is false and the editor is full width again (G-LAYOUT still holds).
4. **Given** landscape, **when** an activity is selected, **then** the same five ids work; sidebar width stays within the UI/01 landscape rule.
5. **Failure:** **Given** a later view is not implemented, **when** the user opens scm/debug/extensions/search, **then** they get the placeholder, not a crash and not an invented wire payload.

## Examples of done

- **UI:** Portrait: five activity targets on the bottom bar. Explorer = current tree. Search/SCM/Debug/Extensions = empty host with the activity name. Closing the drawer restores full-width Monaco.
- **API:** After tapping debug: `{ activeActivity: "debug", sidebarOpen: true, orientation: "portrait", panelOpen: <unchanged>, panelHeight: <unchanged> }` — still **C-UI-LAYOUT** only.
- **Native:** No new JSI module. No `vs/*` from `src/ui`. File tree still uses Host file DTOs already in the shell (Wave 3 upgrades explorer).

## Definition of done

- [ ] Acceptance criteria pass
- [ ] Published outputs match the named contracts (no silent field rename)
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`
- [ ] Explorer file open/save still works; placeholders do not call missing Host APIs
- [ ] UI does not import `vs/*`

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-LAYOUT (regression) | Portrait emulator: each `ActivityId` + closed sidebar | All five ids selectable; explorer tree unchanged; other four placeholders; sidebar closed ⇒ editor full width. |

This leaf does not add a new gate id. Wave 2 exit remains G-LAYOUT ∧ G-EDITOR ∧ G-MIRROR.

## Integration gate (what the next plan may assume)

- Activity ids are exactly the C-UI-LAYOUT union. Later views mount into the drawer host keyed by `ActivityId`.
- Explorer content may still be the MVP `FileTree` until `Workspace/01-explorer-editors.md`.
- Search overlay (`UI/05` / current search-in-files) is not replaced by the search activity placeholder.
- No C-SCM / C-DEBUG / C-EXT data is required to render the host.

## Out of scope

- Real explorer / editor groups — `Workspace/01-explorer-editors.md`.
- Search view + C-SEARCH — `Workspace/03-search.md`.
- Git SCM view — `SCM/01-git.md`. Debug viewlet — `Debug/01-debug-session.md`. Extensions view — `Extensions/01-management.md`.
- Panel tabs — `UI/04-panel.md`. Command palette — `UI/05-overlays.md`.
- Auxiliary bar / second side bar.

## Stop if

Stack change (Expo, Flutter, embedding the desktop workbench DOM), or editing `vendor/vscode` in-tree instead of injection/`patches/`. Stop if portrait editor is no longer full width when the sidebar is closed, or if UI imports `vs/*`.
