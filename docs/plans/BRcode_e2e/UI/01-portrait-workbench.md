---
title: "Portrait workbench layout"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 2
plan_id: UI/01-portrait-workbench
---

# Portrait workbench layout

## Goal

A commuting developer in portrait gets a full-width Monaco editor with workbench *parts* instead of ad-hoc chrome: a bottom **activity** bar, a left **sidebar** drawer, the **editor**, a **panel** bottom sheet, **status**, and **title**. The existing burger still opens files, now as the **explorer** activity. Landscape is a second layout of the same parts, not a second product. Additive on `src/ui/EditorShell.tsx`.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`.

## Depends on

- Wave 1 Done: `Core/01-host-kernel.md` (G-HOST-BOOT), `Core/02-uri-workspace.md` (G-URI).
- Inside Wave 2 this plan is parallel with `UI/02-editor-surface.md`, `UI/05-overlays.md`, `Native/02-saf-posix-mirror.md`.
- Contracts consumed: `C-HOST`, `C-URI`.
- Substrate: shipped `EditorShell.tsx` (burger tree Modal, toolbar title, tabs, status bar, terminal probe).

## Inputs

From **C-HOST** (read only):

- `HostHandle.ready` — chrome assumes `bootHost()` already resolved (`App.tsx`).
- `HostHandle.vscodeVersion`, `HostHandle.revision` — optional title/status display; do not parse.

From **C-URI** (read only, for the title part):

- `WorkspaceIdentity.folders` (`WorkspaceFolderDTO.uri`, `.name`, `.index`)
- `WorkspaceIdentity.safTreeUri` — unused by layout; do not require extra fields.

No layout fields are required of producers. `LayoutDTO` is this plan’s output.

## Outputs

Produces **C-UI-LAYOUT** (frozen in the master registry). Downstream UI leaves may depend only on:

```
PartId = "activity" | "sidebar" | "editor" | "panel" | "status" | "title"

LayoutDTO {
  orientation: "portrait" | "landscape"
  sidebarOpen: boolean
  panelOpen: boolean
  panelHeight: number          // px, clamped
  activeActivity: ActivityId
}

ActivityId = "explorer" | "search" | "scm" | "debug" | "extensions"
```

Portrait mapping (D3): editor full width; activity = **bottom bar**; sidebar = **left drawer**; panel = **bottom sheet**. Current burger → `activeActivity: "explorer"` and `sidebarOpen: true`. Landscape: activity *may* be a left rail; sidebar *may* stay open at ≤ 36% width; landscape is not required to use the product.

Does not extend C-EDITOR, C-CMD, or C-FILE.

## Vendor sources

Map part IDs to RN Fabric. Do **not** load or embed these files. No `patches/` expected.

- `vendor/vscode/src/vs/workbench/browser/layout.ts`
- `vendor/vscode/src/vs/workbench/services/layout/browser/layoutService.ts`
- `vendor/vscode/src/vs/workbench/browser/parts/activitybar/activitybarPart.ts`
- `vendor/vscode/src/vs/workbench/browser/parts/sidebar/sidebarPart.ts`
- `vendor/vscode/src/vs/workbench/browser/parts/editor/editorPart.ts`
- `vendor/vscode/src/vs/workbench/browser/parts/panel/panelPart.ts`
- `vendor/vscode/src/vs/workbench/browser/parts/statusbar/statusbarPart.ts`
- `vendor/vscode/src/vs/workbench/browser/parts/titlebar/titlebarPart.ts`
- `vendor/vscode/src/vs/workbench/common/views.ts`

## Acceptance criteria

1. **Given** a folder is open in portrait and the sidebar is closed, **when** the workbench renders, **then** the editor part is full width (screen width minus padding) and there is no persistent tree strip.
2. **Given** the burger / explorer control, **when** the user opens it, **then** `LayoutDTO.activeActivity` is `"explorer"`, `sidebarOpen` is true, and the existing file tree appears in the left drawer; dismissing the drawer returns to criterion 1.
3. **Given** all six `PartId`s, **when** the shell is visible, **then** activity (bottom bar in portrait), sidebar (drawer), editor (tabs + Monaco), panel (bottom sheet chrome), status, and title are present; hit targets on activity/title are ≥ 44 dp; colors stay VS Code dark (`#1e1e1e`, `#007acc`).
4. **Given** landscape, **when** orientation becomes `"landscape"`, **then** the same parts remain; activity may be a left rail and sidebar may remain open at ≤ 36% width; the user can still close the sidebar and edit.
5. **Failure:** **Given** a drawer or sheet gesture fails or the keyboard is open, **when** layout cannot apply a requested `panelHeight`, **then** height stays clamped, the editor remains usable, and the app does not crash.

## Examples of done

- **UI:** Portrait emulator, sidebar closed: Monaco edge-to-edge under title/tabs, activity icons along the bottom, status bar on `#007acc`, no tree column. Burger opens a left drawer titled for explorer with the existing `FileTree`.
- **API:** Publishing `{ orientation: "portrait", sidebarOpen: false, panelOpen: false, panelHeight: <clamped px>, activeActivity: "explorer" }` matches **C-UI-LAYOUT**. Opening the burger flips `sidebarOpen` to true without new fields.
- **Native:** No new TurboModule. `vendor/vscode` untouched. Layout is RN state in `EditorShell.tsx` (or a tiny host facade re-exporting the DTO). No `vs/*` import from `src/ui`.

## Definition of done

- [ ] Acceptance criteria pass
- [ ] Published outputs match the named contracts (no silent field rename)
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`
- [ ] Burger still lists/opens files; tabs, save, palette, and last-folder resume still work
- [ ] `src/ui` talks Host API DTOs / command IDs only

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-LAYOUT | Portrait emulator screenshot + layout unit test | Burger closed: editor width == screen width minus padding; no persistent tree strip. `LayoutDTO` round-trip uses only registry fields. |

## Integration gate (what the next plan may assume)

- **C-UI-LAYOUT** is the only layout I/O. `UI/03` and `UI/04` may bind drawer/sheet *content* to `PartId` + `ActivityId`.
- Portrait + sidebar closed ⇒ full-width editor. Violating that is stop-the-line.
- Burger ≡ explorer activity. File tree remains until `Workspace/01-explorer-editors.md`.
- Panel *chrome* exists (`panelOpen`, `panelHeight`); tab bodies are `UI/04-panel.md`.
- Overlays stay `UI/05-overlays.md`. Editor protocol stays `UI/02-editor-surface.md`.
- UI still does not import `vs/*`.

## Out of scope

- Drawer views for search / SCM / debug / extensions — `UI/03-activity-sidebar.md` (placeholders), then `Workspace/03-search.md`, `SCM/01-git.md`, `Debug/01-debug-session.md`, `Extensions/01-management.md`.
- Panel tab bodies — `UI/04-panel.md`; PTY — `Native/03-pty.md` / `Terminal/01-integrated-terminal.md`.
- Monaco protocol v2 — `UI/02-editor-surface.md`. Palette → C-CMD — `UI/05-overlays.md`.
- Editor groups — `Workspace/01-explorer-editors.md`. Embedding `workbench.html`.

## Stop if

Stack change (Expo, Flutter, embedding the desktop workbench DOM), or editing `vendor/vscode` in-tree instead of injection/`patches/`. Stop if the portrait editor is no longer full width when the sidebar is closed.
