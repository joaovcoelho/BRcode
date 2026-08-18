---
title: "Workspace identity"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 1
plan_id: Core/02-uri-workspace
---

# Workspace identity

## Goal

After Open folder on a portrait phone, the Host publishes one **C-URI** `WorkspaceIdentity`: stable `id`, single `folders[]` entry, `posixRoot` on disk (`file://`), `safTreeUri` when the user picked via SAF, and `policy` `"mirror"` or `"posix-direct"`. Title and later EH/git/PTY cwd use this identity. Bidirectional copy is `Native/02`, not this plan.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`.

## Depends on

- `Core/01-host-kernel.md` Done (**G-HOST-BOOT**).
- Consumes **C-HOST** (`bootHost()` collection).
- Wave 0: `NativeBRCoreFS` pick/resume (`getLastTreeUri` / persistable grant), `src/services/workspaceStore.ts` (`workspaceUri`).

## Inputs

**C-HOST** — collection must be live so URI/workspace services can register.

Wave 0 folder string is a SAF tree URI (or empty). SharedPreferences last-folder resume stays. This plan **reads** that URI and **publishes** **C-URI**; it does not add DTO fields.

**C-URI** fields this plan fills (registry, no extras): `WorkspaceFolderDTO { uri, name, index }`, `WorkspaceIdentity { id, folders, posixRoot, safTreeUri, policy }`, `toFileUri(uri)`, `toDisplayPath(uri)`.

## Outputs

Produces **C-URI**. Rules from the master plan:

- `posixRoot` is always set after a folder is open (always a `file://` path, even when `folders[0].uri` is `brcode-saf:`).
- `safTreeUri` is set when the user picked via SAF; otherwise `null`.
- `policy: "mirror"` — Native will keep `posixRoot` in sync (owned by `Native/02-saf-posix-mirror.md`).
- `policy: "posix-direct"` — only if the grant already has a real path we can `stat` (e.g. emulator `/sdcard/...`).
- Single-folder first: Wave 1–7 may assume `folders.length === 1`. Multi-root (`folders.length > 1`) is a compatible extension, not this plan.

Host API: open/resume/close folder → one `WorkspaceIdentity`. UI displays `toDisplayPath`; never imports `URI` from `vs/*`.

## Vendor sources

Inject; do not fork:

- `vendor/vscode/src/vs/base/common/uri.ts`
- `vendor/vscode/src/vs/base/common/resources.ts`
- `vendor/vscode/src/vs/platform/uriIdentity/common/uriIdentity.ts` (`IUriIdentityService`)
- `vendor/vscode/src/vs/platform/uriIdentity/common/uriIdentityService.ts`
- `vendor/vscode/src/vs/platform/workspace/common/workspace.ts` (`IWorkspaceContextService`, folder identifiers)
- `vendor/vscode/src/vs/platform/workspaces/common/workspaces.ts`
- `vendor/vscode/src/vs/platform/workspaces/common/workspaceIdentifier.ts`
- `vendor/vscode/src/vs/workbench/services/workspaces/common/workspaceIdentityService.ts` (`IWorkspaceIdentityService`)
- `vendor/vscode/src/vs/workbench/services/workspaces/common/workspaceUtils.ts`
- `vendor/vscode/src/vs/workbench/services/workspaces/browser/` (workspace service wiring; Android impl registered here, not Electron)

`posixRoot` directory: app-private tree (Kotlin already uses `filesDir` in `NativeBRCoreFSModule.kt`). Creating/ensuring that directory is this plan; full SAF↔posix sync is **C-MIRROR**.

## Acceptance criteria

1. **Given** portrait Open folder via SAF, **when** the grant succeeds, **then** Host publishes one `WorkspaceIdentity` with `folders.length === 1`, `safTreeUri` non-null, `posixRoot` a `file://` path that exists on disk, `policy` `"mirror"` or `"posix-direct"`.
2. **Given** last-folder resume, **when** the persistable URI is still valid, **then** the same `id` is republished without a second picker.
3. **Given** picker cancel, **when** the user dismisses SAF, **then** no identity is published; empty Open-folder chrome remains.
4. **Given** a `brcode-saf:` child URI, **when** UI calls `toDisplayPath`, **then** the title shows a POSIX-looking path, not the raw content URI.
5. **Given** Close folder, **when** executed, **then** identity is cleared and `posixRoot` is not reused as cwd until the next open.

## Examples of done

- **UI:** Portrait title uses `WorkspaceFolderDTO.name` / `toDisplayPath`; burger tree still lists the SAF folder.
- **API:** Identity JSON with `folders[0].index === 0`, `posixRoot` starting `file://`, `safTreeUri` matching the grant.
- **Native:** `posixRoot` path exists under app-private storage (`ls` / `stat` on emulator).

## Definition of done

- [ ] Acceptance criteria pass
- [ ] Published outputs match **C-URI** (no silent field rename)
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-URI | Jest identity after mocked open; emulator open-folder | One `WorkspaceIdentity` published; `posixRoot` exists on disk |

## Integration gate (what the next plan may assume)

- After open, **C-URI** is the workspace source of truth. `Core/03` maps schemes through `toFileUri`.
- EH/git/PTY cwd **will** be `posixRoot` (consumers: `Core/06`, `Native/03`, `SCM/01`).
- `policy` is published; `syncToSaf` / `syncFromSaf` are **C-MIRROR**, not this plan.
- Single-folder only.

## Out of scope

`IFileService` (`Core/03`, **C-FILE**). POSIX mirror loops (`Native/02`, **C-MIRROR**, Wave 2). Multi-root (D9). Untitled buffers (`Workspace/02-working-copy.md`). Explorer chrome (`UI/03`, `Workspace/01`).

## Stop if

Expo/Flutter; embedding the desktop workbench DOM; editing `vendor/vscode` in-tree; taking `MANAGE_EXTERNAL_STORAGE` as the default file model; skipping `posixRoot` on disk; UI importing `vs/*`.
