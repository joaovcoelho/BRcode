---
title: "Search in files via ISearchService"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 3
plan_id: Workspace/03-search
---

# Search in files via ISearchService

## Goal

A commuting developer searches the open folder from the existing search overlay (and the search activity when present) and jumps to a hit. The JS `walkFiles` + per-file `searchInText` scan is replaced by VS Code `ISearchService` text search on `posixRoot`. Hits still look like today’s results. Default cap stays **200**; hard cap **10000**. Additive on the current RN 0.87 host: same overlay, same tap-to-open, no new search chrome required.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`.

## Depends on

- `Core/01-host-kernel.md` (G-HOST-BOOT).
- `Core/02-uri-workspace.md` (C-URI, G-URI — `posixRoot` exists).
- `Core/03-file-service.md` (C-FILE, G-FILE).
- `Native/02-saf-posix-mirror.md` (G-MIRROR) so `posixRoot` has the files the user sees.
- `UI/02-editor-surface.md` (C-EDITOR `load` / `goto` for hit jump).
- `UI/05-overlays.md` if the search overlay has already moved there; otherwise keep the overlay in `EditorShell`.

Does **not** wait on `Workspace/01-explorer-editors.md` or `Workspace/02-working-copy.md` except that opening a hit uses the same confirm-discard already in the shell.

Contracts consumed: `C-HOST`, `C-URI`, `C-FILE`. This plan **produces C-SEARCH**.

## Inputs

From **C-URI** (read): `WorkspaceIdentity.posixRoot` (always `file://` after folder open). Search roots on that path. `toFileUri` / `toDisplayPath` as needed so `SearchHitDTO.uri` is the same canonical URI explorer/tabs use. `folders.length === 1` is enough.

From **C-FILE** (read, via search service): UTF-8 text files under `posixRoot`. Skip `OVERSIZE` / `NOT_UTF8` / binary the same way today’s loop continues on `OVERSIZE`. Do not search outside `posixRoot` (fail closed; child-of-posixRoot).

From the current overlay: query string the user typed. Map to C-SEARCH `SearchQueryDTO` with `isRegex: false`, `isCaseSensitive: false` so results match today’s case-insensitive substring helper unless the overlay later exposes those flags (optional fields already on the DTO).

## Outputs

**Produces C-SEARCH** (master-plan registry; do not rename fields).

```
SearchQueryDTO {
  pattern: string
  isRegex: boolean
  isCaseSensitive: boolean
  include?: string
  exclude?: string
  maxResults: number           // default 200, hard cap 10000
}

SearchHitDTO {
  uri: string
  name: string
  line: number
  preview: string
}
```

Host API: accept `SearchQueryDTO`, return `SearchHitDTO[]`. If `maxResults` omitted, use 200. If `maxResults > 10000`, clamp to 10000. Empty/whitespace `pattern` → `[]` (same as `searchInText`).

UI keeps the same overlay/view: list of hits, count note, tap hit → open `uri` and C-EDITOR `goto` that `line`. `include` / `exclude` may be omitted this wave; if present they are glob filters on `ISearchService`, not new fields.

Replaces `AndroidFileService.walkFiles` **as the search-in-files engine**. Quick open may still walk files until a later plan says otherwise.

## Vendor sources

Wrap / inject, do not fork:

- `vendor/vscode/src/vs/workbench/services/search/common/search.ts` (`ISearchService`, text search types)
- `vendor/vscode/src/vs/workbench/services/search/common/searchService.ts`
- `vendor/vscode/src/vs/workbench/contrib/search/common/search.ts`

RN overlay is the view. Do not embed `contrib/search` DOM / `searchView.ts` as UI. Implement text search against `posixRoot` via the injected file service. Ripgrep native binary is **not** required this wave if `ISearchService` can run a file-backed text search in-process; do not add a new npm dependency for scanning.

## Acceptance criteria

1. **Given** a folder whose `posixRoot` contains a file with text `a\nfoo bar\n`, **when** the user searches `foo` with defaults (`isRegex: false`, `isCaseSensitive: false`, `maxResults` default), **then** a `SearchHitDTO` matches what `searchInText` would produce for that file: `line: 2`, `preview` the trimmed line, `name` the basename, `uri` the C-URI string for that file.
2. **Given** the same query and a match in a nested directory, **when** search runs, **then** that hit is included (not only the tree root). Results stop at `maxResults` (default 200, never above 10000).
3. **Given** the search overlay, **when** the user taps a hit, **then** the file opens in the editor and the caret/line is that `line` (C-EDITOR `goto`). Dirty switch still confirm-discards.
4. **Given** whitespace-only pattern, **when** search runs, **then** hits are empty and the overlay does not error.
5. **Failure:** **Given** `posixRoot` missing, `PERM`, or a file `OVERSIZE`, **when** search runs, **then** the overlay stays up, oversize files are skipped, hard errors surface as a message, and the app does not crash. Search does not read URIs outside the workspace.

## Examples of done

- **UI:** Palette **Search in files** (or search activity) → type `foo` → list shows `a.txt` / line / `foo bar`. Tap jumps to line 2 in Monaco. Hit note like `N hits` / `No hits`. Overlay still dismisses via scrim / Escape / back.
- **API:** `{ "pattern": "foo", "isRegex": false, "isCaseSensitive": false, "maxResults": 200 }` → `[{ "uri": "<canonical>", "name": "a.txt", "line": 2, "preview": "foo bar" }]`. Jest: fixture file plus nested dir; cap 200 default; request `maxResults: 10001` yields at most 10000.
- **Native / Core:** Search process reads under `posixRoot` only. No `walkFiles` in the search-in-files path. G-SEARCH green.

## Definition of done

- [ ] Acceptance criteria pass
- [ ] Published outputs match the named contracts (no silent field rename)
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-SEARCH | Jest: Host search vs `searchHits` helper + nested fixture; emulator: search hit jump | Query `foo` returns the same hit `searchInText`/`searchHits` would for that file, plus nested directories, up to cap (default 200, hard 10000); tap opens and goes to line |
| G-FILE | Existing file tests | Search did not add a bypass around C-FILE / posixRoot child checks |
| (regression) | Emulator overlay | Search overlay still opens from palette; dismiss scrim / back; empty query = no hits |

## Integration gate (what the next plan may assume)

- C-SEARCH is live: `SearchQueryDTO` in, `SearchHitDTO[]` out, default 200 / cap 10000.
- `SearchHitDTO.uri` is C-URI canonical; languages/debug may reuse hit jump via C-EDITOR `goto`.
- Search-in-files no longer uses `walkFiles`.
- Overlay/view unchanged enough that Wave 4+ does not rewrite search chrome.
- Optional `include` / `exclude` / regex flags may be unused by UI but are valid on the DTO.
- Search editor (separate editor tab) is not shipped.

## Out of scope

- Search editor contrib — later consumer of C-SEARCH; not this leaf.
- Replace-all across files (no replace DTO in C-SEARCH).
- Quick open file picker (`walkFiles` / C-FILE list) — not G-SEARCH.
- Ripgrep binary install, EH `vscode.workspace.findTextInFiles` (Wave 4+ MainThread).
- Explorer tabs / working copy — `Workspace/01` / `02`.
- Adding fields to `SearchHitDTO` or `SearchQueryDTO`.

## Stop if

Stack change (Expo, Flutter, embedding the desktop workbench DOM), or editing `vendor/vscode` in-tree instead of injection/`patches/`. Stop if search invents a second hit type instead of `SearchHitDTO`. Stop if the scan walks SAF URIs outside `posixRoot` or reintroduces unbounded `walkFiles` as the engine. Stop if default/cap leave 200/10000. Stop if the UI imports `vs/*`.
