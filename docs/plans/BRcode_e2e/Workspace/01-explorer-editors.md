---
title: "Explorer tree and editor tabs"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 3
plan_id: Workspace/01-explorer-editors
---

# Explorer tree and editor tabs

## Goal

A commuting developer opens a folder, browses its tree one-handed in the explorer activity, and keeps several files in the existing tab strip. The tree lists through C-FILE. Tab identity is C-URI (`WorkspaceIdentity` + folder URI), not a leftover SAF-only string. Portrait stays a **single editor group** over the one Monaco WebView already shipping. Additive on the current RN 0.87 host: same burger/drawer tree, same tabs, same tap-to-open.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`.

## Depends on

- `Core/01-host-kernel.md` (G-HOST-BOOT).
- `Core/02-uri-workspace.md` (C-URI, G-URI).
- `Core/03-file-service.md` (C-FILE, G-FILE).
- `UI/01-portrait-workbench.md` (C-UI-LAYOUT, G-LAYOUT).
- `UI/02-editor-surface.md` (C-EDITOR, G-EDITOR).
- `UI/03-activity-sidebar.md` (explorer activity / left drawer chrome).

Contracts consumed: `C-HOST`, `C-URI`, `C-FILE`, `C-EDITOR`, `C-UI-LAYOUT`, `C-CMD` (open / save already registered).

## Inputs

From **C-URI** (read): `WorkspaceIdentity.id`, `folders[]` (`WorkspaceFolderDTO.uri`, `.name`, `.index`), `posixRoot`, `safTreeUri`, `policy`. Use `toDisplayPath(uri)` for tree labels when the host URI is not the name. Wave 1–7 may assume `folders.length === 1`.

From **C-FILE** (read): `FileEntryDTO { uri, name, type }`, `StatDTO { uri, type, mtime, ctime, size }`, `ReadResultDTO` when opening a file into the editor, `FileErrorDTO.code` (`NOT_FOUND` | `NOT_UTF8` | `OVERSIZE` | `BUSY` | `PERM` | `FOREIGN` | `IO`). Tree expand = list children of a directory URI. File open = read then C-EDITOR `load`. Limits unchanged: UTF-8 text, 2 MiB Monaco load.

From **C-UI-LAYOUT** (read): `ActivityId` `"explorer"`, `LayoutDTO.sidebarOpen` / `orientation`. Portrait: explorer lives in the left drawer (today’s burger). Landscape may keep the drawer; this plan does not require a persistent tree strip.

From **C-EDITOR** (read/write): existing `load` / `dirty` / `saveRequest`. Opening a tab loads that URI’s text into the single WebView model.

## Outputs

This plan **does not add a contract**. It is a consumer of C-FILE and C-URI.

Tabs remain chrome over one Monaco instance (reload model on tab change). Host-side, inject VS Code `IEditorService` / `IEditorGroupsService` with **one group** in portrait. Do not publish an editor-group DTO. Downstream plans (working copy, search jump, languages) may assume: the active tab URI is a C-URI canonical string; the explorer listing is `FileEntryDTO[]` from C-FILE; closing a tab does not close the workspace.

Create / rename / delete / copy already exist on the native FS. Route them through the Core `IFileService` from `Core/03` with no new fields. Persistence of file bytes stays **C-FILE** `WriteRequestDTO` (owned by `Workspace/02-working-copy.md` for dirty/save).

## Vendor sources

Wrap / inject, do not fork:

- `vendor/vscode/src/vs/workbench/contrib/files/common/files.ts`
- `vendor/vscode/src/vs/workbench/contrib/files/browser/explorerService.ts`
- `vendor/vscode/src/vs/workbench/contrib/files/browser/views/explorerView.ts` (logic only; RN drawer is the view)
- `vendor/vscode/src/vs/workbench/contrib/files/browser/fileActions.ts`
- `vendor/vscode/src/vs/workbench/services/editor/common/editorService.ts`
- `vendor/vscode/src/vs/workbench/services/editor/common/editorGroupsService.ts`
- `vendor/vscode/src/vs/workbench/services/editor/common/editor.ts`

Do not mount `workbench.html` or desktop editor-part DOM. A `patches/*.patch` is allowed only if a constructor is sealed; name the file and why in the executing notes, not a new DTO.

## Acceptance criteria

1. **Given** a folder is open and G-URI/G-FILE are green, **when** the user opens the explorer activity in portrait, **then** the tree shows `FileEntryDTO` children of `WorkspaceIdentity.folders[0].uri` (directories expandable via list).
2. **Given** a UTF-8 file under that folder, **when** the user taps it, **then** a tab appears (or focuses if already open), C-EDITOR `load` runs, and the tab key is that file’s C-URI `uri` string. Existing tab strip UX is kept (name, active style, × close).
3. **Given** several tabs, **when** the user closes one, **then** the folder stays open, remaining tabs remain, and if the closed tab was active the editor shows another open tab or an empty model. Closing the last tab does not call workspace close.
4. **Given** portrait with sidebar closed, **when** the editor is visible, **then** there is exactly one editor group and editor width still matches G-LAYOUT (full width minus padding; no persistent tree strip).
5. **Failure:** **Given** list/stat/read returns `FileErrorDTO` `PERM` / `FOREIGN` / `NOT_FOUND`, **when** the user expands a node or opens a file, **then** the tree does not crash, an error is shown, and other nodes remain usable.

## Examples of done

- **UI:** Portrait emulator, burger/explorer open: folder name from `WorkspaceFolderDTO.name`, folders and files listed, tap `readme.md` adds a tab labeled `readme.md`. Tab strip still horizontal above Monaco. Sidebar closed: editor is full width. No second editor pane.
- **API:** After open folder, explorer list payload is `FileEntryDTO[]` with `uri` matching C-URI canonical form (same string later used as tab id). Open file yields `ReadResultDTO { uri, encoding: "utf8", text }` then C-EDITOR `load`.
- **Native / Core:** InstantiationService `get(IEditorGroupsService)` reports a single group. `posixRoot` from C-URI exists; tree did not bypass C-FILE.

## Definition of done

- [ ] Acceptance criteria pass
- [ ] Published outputs match the named contracts (no silent field rename)
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-URI | Jest: identity after open folder | Tabs and tree nodes use `WorkspaceIdentity.folders[0].uri` / file URIs from that identity |
| G-FILE | Jest mocks + emulator list/read | Expand directory = C-FILE list; open file = C-FILE read; no raw SAF walk in the new tree path |
| G-LAYOUT | Portrait emulator | Sidebar closed → one editor group, editor full width; explorer is drawer/activity not a strip |
| (regression) | Emulator: open folder, edit, tabs | Existing tab switch, close-tab, burger tree still work |

## Integration gate (what the next plan may assume)

- Explorer listing is C-FILE `FileEntryDTO[]` keyed by C-URI strings.
- Active editor URI is the selected tab’s `uri`; one Monaco model; one group in portrait.
- Current tabs remain: tap to load, × to close, folder stays open when tabs empty.
- Confirm-discard on dirty switch remains until `Workspace/02-working-copy.md` owns dirty; this plan must not remove it.
- No editor-group wire format exists; split groups are not available.

## Out of scope

- Dirty, untitled, save durability — `Workspace/02-working-copy.md`.
- Search-in-files — `Workspace/03-search.md` (quick open may still use a bounded walk; this plan does not replace it with ISearchService).
- Multi-group / split editors, grid, preview editors.
- Breadcrumbs, Timeline, SCM decorations — `SCM/01-git.md` and later.
- Extension Host, custom editors, notebooks.
- Changing C-FILE / C-URI field names or adding an explorer DTO to the master plan.

## Stop if

Stack change (Expo, Flutter, embedding the desktop workbench DOM), or editing `vendor/vscode` in-tree instead of injection/`patches/`. Stop if portrait grows a required side column or a second editor group. Stop if the UI imports `vs/*`. Stop if tab identity ignores C-URI and stays a parallel SAF-only table.
