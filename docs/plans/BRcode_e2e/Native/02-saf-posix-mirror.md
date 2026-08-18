---
title: "SAF ↔ POSIX mirror (C-MIRROR)"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 2
plan_id: Native/02-saf-posix-mirror
---

# SAF ↔ POSIX mirror (C-MIRROR)

## Goal

A commuting developer still picks a folder with SAF and edits in Monaco. After this plan that grant also has a real POSIX cwd: `WorkspaceIdentity.posixRoot` on disk, kept bidirectional with the SAF tree when `policy` is `"mirror"`. Git, EH, and PTY can use `file:` under `posixRoot` without `MANAGE_EXTERNAL_STORAGE`. User-facing open/save stays additive. Fail closed on `FOREIGN`.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`.

## Depends on

- `Native/01-jsi-surface.md` Done (`G-JSI`) — `NativeBRCoreFS.posixRoot()`, `mirrorSync()`.
- `Core/02-uri-workspace.md` Done (`G-URI`) — `WorkspaceIdentity`.
- `Core/03-file-service.md` Done (`G-FILE`) — Host `IFileService` / C-FILE operations.
- Consumes `C-URI`, `C-FILE`, `C-NATIVE`. Wave 1 exit (`G-HOST-BOOT` ∧ `G-URI` ∧ `G-FILE` ∧ `G-CMD` ∧ `G-CFG` ∧ `G-JSI`) must be green.

## Inputs

`C-URI` — this plan reads:

- `WorkspaceIdentity.id`, `folders` (`WorkspaceFolderDTO.uri|name|index`), `posixRoot`, `safTreeUri`, `policy` (`"mirror"` \| `"posix-direct"`)
- Rules already frozen: `posixRoot` is always a `file://` path; `safTreeUri` set when the user picked via SAF; `"mirror"` means Native keeps `posixRoot` in sync; Waves 1–7 may assume `folders.length === 1`

`C-FILE` — operations and errors this plan must honor:

- `StatDTO { uri, type, mtime, ctime, size }`
- `FileEntryDTO { uri, name, type }` (`FileTypeDTO`: `"file"` \| `"directory"` \| `"unknown"`)
- `ReadResultDTO` / `WriteRequestDTO` (`encoding: "utf8"`)
- `FileErrorDTO.code`: `"NOT_FOUND"` \| `"NOT_UTF8"` \| `"OVERSIZE"` \| `"BUSY"` \| `"PERM"` \| `"FOREIGN"` \| `"IO"`

`C-NATIVE` — `NativeBRCoreFS` kept methods plus `posixRoot()`, `mirrorSync()`.

Limits unchanged: UTF-8 text editor; 2 MiB Monaco load; child-of-tree / child-of-posixRoot.

## Outputs

Produces **`C-MIRROR`**. Downstream (`C-FILE` consumers, `C-EH`, `C-TERM`, `C-SCM`) may depend only on:

```
MirrorStatusDTO {
  policy: "mirror" | "posix-direct"
  posixRoot: string
  safTreeUri: string | null
  dirty: boolean               // local posix ahead of SAF
  lastSyncError?: string
}

syncToSaf(): Promise<void>     // posix -> SAF
syncFromSaf(): Promise<void>   // SAF -> posix
```

Extends `C-FILE` for the SAF tree when `safTreeUri` is set: `stat` / `read` / `write` / `list` round-trip on `posixRoot` and on the SAF tree after sync (master `G-FILE` / `G-MIRROR`). Extends `C-NATIVE` by making `posixRoot()` and `mirrorSync()` real (no new method names).

Default policy **mirror**: opening a SAF folder materializes `posixRoot` and keeps it bidirectional. If the grant already has a real path we can `stat` (emulator `/sdcard/...` with permission), policy may be `"posix-direct"` and skip the copy.

Gate this leaf owns: **`G-MIRROR`**.

## Vendor sources

Inject Android providers; do not fork `vendor/vscode`. No `patches/` unless a sealed constructor blocks injection (justify if used).

- `vendor/vscode/src/vs/platform/files/common/files.ts` — `IFileService`, `IFileSystemProvider`, `IStat`
- `vendor/vscode/src/vs/platform/files/node/diskFileSystemProvider.ts` — POSIX `file:` provider to inject against `posixRoot` (do not copy-paste into `src/`)
- `vendor/vscode/src/vs/platform/files/common/diskFileSystemProvider.ts` — shared disk provider types
- `vendor/vscode/src/vs/workbench/services/files/` — workbench file service registration (Core/03 owns DI; this leaf is native sync + posix tree)

SAF remains DocumentsContract in `NativeBRCoreFSModule.kt` (`isUnderTree` / `requireTreeDoc`). POSIX tree is app-private unless `"posix-direct"`. UI still uses C-FILE DTOs, not `IFileService`.

## Acceptance criteria

1. Given A1 grants a SAF folder on a portrait emulator, when `WorkspaceIdentity` is published with `policy: "mirror"`, then `posixRoot` exists on disk and `NativeBRCoreFS.posixRoot()` matches `WorkspaceIdentity.posixRoot`.
2. Given a UTF-8 file created or edited in Monaco and saved via C-FILE, when `syncToSaf()` completes, then SAF listing and `posixRoot` listing agree for that path (`G-MIRROR`).
3. Given a new file that appears only on the SAF tree, when `syncFromSaf()` completes, then it is listed under `posixRoot` with matching `FileEntryDTO.name`.
4. Given `policy: "posix-direct"` (stat-able real path), when the folder opens, then Native does not require a full tree copy; `MirrorStatusDTO.policy` is `"posix-direct"` and `dirty` reflects whether posix is ahead.
5. Failure: given a URI or path that is not a child of the granted SAF tree and not a child of `posixRoot`, when read/write/sync is attempted, then `FileErrorDTO.code === "FOREIGN"`, neither tree is mutated, and the app stays up. Delete on one side after sync removes the file on the other.

## Examples of done

- UI: A1 still sees the burger tree and Monaco; after save, no extra “sync” chrome is required. Portrait editor remains full width with burger closed.
- API: `MirrorStatusDTO` example after a dirty save, before `syncToSaf`: `{ "policy": "mirror", "posixRoot": "file:///…", "safTreeUri": "content://…", "dirty": true }`. After successful `syncToSaf()`, `dirty` is false and `lastSyncError` is absent. `FileErrorDTO` for a path outside the tree: `{ "code": "FOREIGN", "message": "…", "uri": "…" }`.
- Native: `posixRoot` directory exists; a file written in Monaco is visible via SAF listing and via POSIX `stat` after `syncToSaf()`. Log may show mirror policy. No `MANAGE_EXTERNAL_STORAGE` in the manifest as the architecture.

## Definition of done

- [ ] Acceptance criteria pass
- [ ] Published outputs match the named contracts (no silent field rename)
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-MIRROR | Emulator: create/edit/delete in Monaco, then `syncToSaf()`; Jest: FOREIGN + listing equality fixtures | `posixRoot` listing == SAF listing after `syncToSaf()`. FOREIGN fail-closed. Open folder / edit / save / resume still works. |

## Integration gate (what the next plan may assume)

- After a folder is open, `posixRoot` exists; EH, git, and PTY cwd may be `posixRoot`.
- `policy: "mirror"` keeps SAF and posix bidirectional via `syncToSaf` / `syncFromSaf`; `"posix-direct"` skips the copy when `stat` of a real path is allowed.
- `MirrorStatusDTO.dirty` means local posix is ahead of SAF.
- Paths outside posixRoot / SAF tree yield `FOREIGN` (`C-FILE`). Child-of-tree checks remain.
- `C-NATIVE` method names unchanged. No new URI schemes beyond `brcode-saf:`, `file:`, `untitled:` already in the master plan.
- Two schemes, one workspace: user grant is SAF; tools use POSIX.

## Out of scope

- Watcher-driven live sync UI, conflict editor, multi-root — later leaves; C-URI already allows `folders[]` but this wave assumes one folder.
- Real PTY — `Native/03-pty.md`.
- EH sidecar — `Core/06-extension-host.md` (consumes `posixRoot` only).
- Git — `SCM/01-git.md`.
- Replacing Monaco or the SAF picker. Untitled buffers — `Workspace/02-working-copy.md`.
- Shipping a Termux distro or world-writable shared storage.

## Stop if

Stack change (Expo, Flutter, embedding the desktop workbench DOM), or editing `vendor/vscode` in-tree instead of injection/`patches/`. Stop if `MANAGE_EXTERNAL_STORAGE` becomes the default file model, if posix and SAF silently diverge without `FOREIGN`/`lastSyncError`, or if a third path scheme is invented.
