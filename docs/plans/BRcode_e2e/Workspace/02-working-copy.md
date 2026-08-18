---
title: "Working copy dirty save untitled"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 3
plan_id: Workspace/02-working-copy
---

# Working copy dirty save untitled

## Goal

A commuting developer edits in Monaco, sees Modified, and Save persists the buffer through VS Code working-copy / text-file / untitled services — still as C-FILE `WriteRequestDTO`, still only after the native write is durability-flushed. Switching or closing while dirty still asks **Discard changes?** (cancel keeps the buffer). Untitled buffers use the `untitled:` scheme from the architecture until Save materializes a file URI. Additive on the current RN 0.87 host: same confirm-discard, same Save command, same dirty bullet on the active tab.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`.

## Depends on

- `Core/01-host-kernel.md` (G-HOST-BOOT).
- `Core/03-file-service.md` (C-FILE, G-FILE).
- `Core/04-commands-context.md` (C-CMD, G-CMD — `workbench.action.files.save` already required to save the active dirty file via C-FILE).
- `UI/02-editor-surface.md` (C-EDITOR `dirty`, `saveRequest`, `saveResult`, `text`).
- `Native/02-saf-posix-mirror.md` when `WorkspaceIdentity.policy` is `"mirror"` (G-MIRROR): a successful save must be visible on `posixRoot` and SAF after sync.

Does **not** wait on `Workspace/01-explorer-editors.md` or `Workspace/03-search.md` (Wave 3 parallel). Current tabs are enough.

Contracts consumed: `C-HOST`, `C-FILE`, `C-CMD`, `C-EDITOR`, `C-URI` (file URI vs `untitled:`), `C-MIRROR` when applicable.

## Inputs

From **C-EDITOR** (read): `dirty` (boolean), `text` after `saveRequest`, existing `saveResult`. Unsaved edits still live in the WebView ITextModel. This plan does not add protocol fields.

From **C-FILE** (write path): `WriteRequestDTO { uri, text, encoding: "utf8" }`. Save of a file-backed buffer is this object, unchanged. `FileErrorDTO` on failure (`PERM` | `BUSY` | `IO` | `FOREIGN` | `NOT_FOUND` | `OVERSIZE` | `NOT_UTF8`). UTF-8 only; 2 MiB editor load limit unchanged.

From **C-CMD**: `executeCommand("workbench.action.files.save")` (and the palette **Save** view over it). No second hardcoded save table after C-CMD.

From **C-URI**: canonical `uri` for file-backed tabs; `posixRoot` / `safTreeUri` / `policy` so the write hits the same world G-FILE already tests. Architecture scheme `untitled:` for buffers with no file URI yet — not a new DTO.

## Outputs

This plan **does not add a contract**. Persistence output remains **C-FILE** `WriteRequestDTO`.

Dirty tracking moves from ad-hoc `workspaceStore.dirty` into Core working-copy services; the Host still surfaces a boolean the UI already understands (status **Modified** / **Saved**, tab `•`). Untitled: create buffer without a path; Save / Save As becomes a C-FILE write to a real `uri` (existing new-file name prompt is enough — do not invent SaveAsDTO).

`saveResult.ok` is true only after C-FILE write completes, including the native flush/close that MVP save already requires. Last-writer-wins if the file changed on disk (MVP behavior). Failure keeps the dirty buffer and does not clear Monaco.

## Vendor sources

Wrap / inject, do not fork:

- `vendor/vscode/src/vs/workbench/services/workingCopy/common/workingCopy.ts`
- `vendor/vscode/src/vs/workbench/services/workingCopy/common/workingCopyService.ts`
- `vendor/vscode/src/vs/workbench/services/workingCopy/common/workingCopyFileService.ts`
- `vendor/vscode/src/vs/workbench/services/textfile/common/textfiles.ts`
- `vendor/vscode/src/vs/workbench/services/textfile/common/textEditorService.ts`
- `vendor/vscode/src/vs/workbench/services/untitled/common/untitledTextEditorService.ts`

File bytes still go through C-FILE / `IFileService` from `Core/03`, not a parallel write. Do not copy those services into `src/`. Patch only if a constructor is sealed; justify the patch file.

## Acceptance criteria

1. **Given** a file-backed tab is clean, **when** the user types in Monaco, **then** C-EDITOR `dirty: true`, status shows Modified, and the active tab keeps the dirty mark. Process/WebView death must not show Clean for a buffer that never saved (MVP R5).
2. **Given** a dirty file-backed tab, **when** the user runs Save (palette or `executeCommand("workbench.action.files.save")`), **then** Core issues `WriteRequestDTO` for that `uri`, native write **flush/closes before success**, Host reports clean only after that, and G-FILE still holds (posixRoot and SAF-when-mirrored agree after sync).
3. **Given** Save fails (`FileErrorDTO` or failed flush), **when** the error returns, **then** the buffer stays dirty, Monaco is not cleared, and an error is shown (MVP R7).
4. **Given** dirty, **when** the user switches file, closes the tab, or closes the folder, **then** **Discard changes?** / unsaved edits will be lost / Cancel / Discard still appears; Cancel leaves the buffer; Discard proceeds. Default remains confirm-discard.
5. **Failure / untitled:** **Given** an `untitled:` buffer, **when** Save runs without a target path, **then** the existing name prompt runs; on confirm, output is still `WriteRequestDTO` to the created file URI. Cancel leaves the untitled buffer dirty.

## Examples of done

- **UI:** Edit `a.txt`, status **Modified**, tab `a.txt •`. Save → **Saved**, bullet gone. Airplane mode, granted folder: Save still works (no network). Dirty then switch file → confirm dialog; Cancel stays on `a.txt`.
- **API:** Save payload is `WriteRequestDTO { uri: "<canonical>", text: "<buffer>", encoding: "utf8" }`. Palette Save is `executeCommand("workbench.action.files.save")` — G-CMD still true.
- **Native:** `NativeBRCoreFS` write path still `flush()` (and stream close) before resolving success. Jest: mocked write that never flushes must not be treated as saved. Emulator: after Save, file on `posixRoot` (and SAF listing when mirrored) contains the buffer.

## Definition of done

- [ ] Acceptance criteria pass
- [ ] Published outputs match the named contracts (no silent field rename)
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-FILE | Jest mocks + emulator read/write | Save is `WriteRequestDTO` → C-FILE write; success only after durability flush/close; posixRoot (and SAF if `safTreeUri`) contain the text |
| G-CMD | Palette Save | `executeCommand("workbench.action.files.save")` saves the active dirty file via C-FILE |
| G-EDITOR | Protocol tests | `dirty` / `saveRequest` / `saveResult` still work; no new required message fields |
| (regression) | Emulator confirm-discard | Dirty switch/close/close-folder still Alert **Discard changes?**; failed Save keeps dirty |

Wave 3 exit fragment this plan owns: **dirty/save uses C-FILE**; save remains durability-flushed.

## Integration gate (what the next plan may assume)

- File-backed Save = C-FILE `WriteRequestDTO`; no parallel write API.
- Success means flushed native write; UI Clean only after that.
- Confirm-discard copy and Cancel/Discard behavior remain.
- Untitled lives on `untitled:` until a C-FILE write assigns a file URI.
- G-CMD Save path stays the command service, not a second save implementation.
- Search and explorer may treat dirty as Host state; they must not invent a dirty DTO.

## Out of scope

- Explorer tree / extra editor groups — `Workspace/01-explorer-editors.md`.
- Search-in-files — `Workspace/03-search.md`.
- Auto-save, hot exit, backups, local history — `SCM/01-git.md` / later preferences; do not add a backup DTO.
- Settings Sync, remote save.
- Changing `WriteRequestDTO` fields or adding WorkingCopyDTO to the master plan.
- Replacing Monaco’s in-WebView model with a second text buffer in Hermes.

## Stop if

Stack change (Expo, Flutter, embedding the desktop workbench DOM), or editing `vendor/vscode` in-tree instead of injection/`patches/`. Stop if Save skips native flush/close and still reports ok. Stop if confirm-discard is removed. Stop if persistence uses a new DTO instead of `WriteRequestDTO`. Stop if the UI imports `vs/*`.
