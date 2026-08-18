---
title: "File service"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 1
plan_id: Core/03-file-service
---

# File service

## Goal

On a portrait phone, tree list / open / Save use a Core **IFileService**-shaped stack mapped to existing `NativeBRCoreFS` plus posix, while UI only sees **C-FILE** DTOs. UTF-8 ≤ 2 MiB editor limits stay. Child-of-tree / child-of-posixRoot checks stay (fail closed).

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`.

## Depends on

- `Core/01-host-kernel.md` Done (**G-HOST-BOOT**, **C-HOST**).
- `Core/02-uri-workspace.md` Done (**G-URI**, **C-URI**).
- `Native/01-jsi-surface.md` Done (**G-JSI**, **C-NATIVE**): `NativeBRCoreFS` kept, plus `posixRoot()` / `mirrorSync()` from that inventory.
- Consumes **C-HOST**, **C-URI**, **C-NATIVE**.

## Inputs

**C-URI** — `WorkspaceIdentity.posixRoot`, `safTreeUri`, `policy`, `toFileUri`.

**C-NATIVE** — existing `NativeBRCoreFS` (`specs/NativeBRCoreFS.ts`, `android/.../NativeBRCoreFSModule.kt`): `listChildren`, `readFile`, `writeFile`, `createFile`, `renameEntry`, `deleteEntry`, `copyFile`, tree grant. Plus posix methods from `Native/01`.

Today's UI uses `AndroidFileService` + narrow `FileEntry` (`src/services/vscode-types.ts`). Replace that Host surface with **C-FILE** DTOs; keep SAF behavior.

Limits (registry, unchanged): UTF-8 only for the text editor; max 2 MiB for Monaco load; binary listed but read as `OVERSIZE` / `NOT_UTF8`.

## Outputs

Produces **C-FILE** (UI DTOs; Core implements `IFileService` / `IFileSystemProvider` internally):

```
FileTypeDTO = "file" | "directory" | "unknown"
StatDTO { uri, type, mtime, ctime, size }
FileEntryDTO { uri, name, type }
ReadResultDTO { uri, encoding: "utf8", text }
WriteRequestDTO { uri, text, encoding: "utf8" }
FileErrorDTO { code, message, uri? }
```

`FileErrorDTO.code` exact: `"NOT_FOUND" | "NOT_UTF8" | "OVERSIZE" | "BUSY" | "PERM" | "FOREIGN" | "IO"`.

`FOREIGN` = URI outside the open tree / `posixRoot`. `untitled:` is `Workspace/02`. Full bidirectional listing equality is **G-MIRROR** (`Native/02`); this plan still round-trips both schemes when `safTreeUri` is set.

## Vendor sources

Inject Android providers; do not copy `fileService.ts` into `src/`:

- `vendor/vscode/src/vs/platform/files/common/files.ts` (`IFileService`, `IFileSystemProvider`)
- `vendor/vscode/src/vs/platform/files/common/fileService.ts`
- `vendor/vscode/src/vs/platform/files/common/diskFileSystemProvider.ts`
- `vendor/vscode/src/vs/platform/files/node/diskFileSystemProvider.ts` (shape for `file:`; Hermes cannot run it — wrap JSI posix instead)
- `vendor/vscode/src/vs/workbench/services/files/common/elevatedFileService.ts`
- `vendor/vscode/src/vs/workbench/services/files/browser/elevatedFileService.ts`
- `vendor/vscode/src/vs/workbench/contrib/files/common/files.ts`
- `vendor/vscode/src/vs/workbench/api/browser/mainThreadFileSystem.ts` (consumer later via **C-EH**; register provider now)

Schemes: `brcode-saf:` → existing SAF TM; `file:` → posix under `posixRoot`.

## Acceptance criteria

1. **Given** an open folder, **when** UI `list`s `posixRoot`, **then** `FileEntryDTO[]` round-trips (`stat`/`read`/`write`/`list`) without UI importing `IFileService`.
2. **Given** `safTreeUri` set and `policy: "mirror"`, **when** the same relative file is `stat`/`read`/`write`/`list`ed on SAF, **then** operations succeed via `NativeBRCoreFS` (Wave 1 gate; listing equality after sync is **G-MIRROR**).
3. **Given** a 2 MiB+ or non-UTF-8 file, **when** the editor loads it, **then** `FileErrorDTO.code` is `OVERSIZE` or `NOT_UTF8`; listing still works.
4. **Given** a URI outside the tree, **when** read/write is attempted, **then** `FOREIGN` and no bytes leave the grant.
5. **Given** revoked permission, **when** Save runs, **then** `PERM` (or `IO`); dirty buffer stays (Wave 0).

## Examples of done

- **UI:** Portrait tree + Monaco Save still work; errors show `FileErrorDTO.message`.
- **API:** `write` `{ "uri": "file:///…/a.txt", "text": "hi", "encoding": "utf8" }` then `read` returns the same `text`.
- **Native:** SAF write visible in DocumentsUI; posix file visible under `posixRoot`.

## Definition of done

- [ ] Acceptance criteria pass
- [ ] Published outputs match **C-FILE** (codes exact; no silent rename)
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-FILE | Jest mocked TM + emulator read/write | `stat`/`read`/`write`/`list` round-trip on `posixRoot`; when `safTreeUri` set, same on SAF |

## Integration gate (what the next plan may assume)

- UI/Host file API is **C-FILE** DTOs only. `src/ui` does not import `vs/*` or `AndroidFileService` types as the public surface.
- `workbench.action.files.save` (`Core/04`) can persist via this service.
- `MainThreadFileSystem` (`Core/06`) will call this same `IFileService`.
- Fail closed: child checks remain.

## Out of scope

Working copies / untitled (`Workspace/02`). Search (`Workspace/03`, **C-SEARCH**). Full mirror loop (`Native/02`, **C-MIRROR**). Binary viewers. Raising the 2 MiB cap (master-plan edit).

## Stop if

Expo/Flutter; embedding desktop workbench DOM; in-tree `vendor/vscode` edits; `MANAGE_EXTERNAL_STORAGE` as architecture; inventing error codes; UI importing `vs/*`.
