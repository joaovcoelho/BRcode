---
title: "Language features via Extension Host"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 5
plan_id: Languages/01-language-features
---

# Language features via Extension Host

## Goal

A commuting developer opens a file under the workspace and gets IntelliSense from a real VS Code language extension: completions in Monaco, hover, go-to-definition, and format document. Providers run on the Node Extension Host. The Host maps results onto C-EDITOR. No second language stack.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`. Do not ship a custom LSP client; JS language servers stay inside EH extensions (`vscode.languages` / `vscode-languageclient` on the sidecar).

## Depends on

- `Core/06-extension-host.md` Done (`G-EH`).
- `UI/02-editor-surface.md` Done (`G-EDITOR`); C-EDITOR already carries `complete` / `completions` and `diagnostics`.
- `Core/01-host-kernel.md`, `Core/02-uri-workspace.md`, `Core/03-file-service.md`, `Core/04-commands-context.md` Done.
- Consumes: `C-EH`, `C-EDITOR`, `C-HOST`, `C-URI`, `C-FILE`, `C-CMD`.

## Inputs

From **C-EH** (producer `Core/06`): `ExtHostStatusDTO.state === "ready"`, transport `rpcProtocol` + `extHost.protocol.ts`. This plan **fills** the `MainThreadLanguageFeatures` customer that Wave 4 left as `NotImplemented`. Documents/editors already visible to EH via the MainThread customers Core/06 registered.

From **C-EDITOR** (producer `UI/02`):

- Web → Host: `{ type: "complete", requestId: number, position: {line,column} }`
- Existing `cursor`, `load`, `goto` (definition reveal uses `goto`; do not add a location message).

From **C-URI**: `WorkspaceIdentity.posixRoot` and folder `uri` so providers resolve the same resource EH opened.

From **C-FILE**: current buffer identity (`uri`, utf8 text) for format edits and definition targets in-tree.

From **C-CMD**: `executeCommand` for `editor.action.showHover`, `editor.action.revealDefinition`, `editor.action.formatDocument` (ids from VS Code command registry, not a second palette table).

## Outputs

This plan **extends consumption** of **C-EDITOR** (does not rename fields, does not add Host→Web types):

- Host → Web: `{ type: "completions", items: CompletionDTO[], requestId: number }`
- `CompletionDTO { label: string, kind?: string, insertText: string, detail?: string }`
- Host → Web: `{ type: "diagnostics", items: MarkerDTO[] }` for squiggles from language extensions (same `MarkerDTO` as the registry; Problems UI is `Languages/02`).
- `MarkerDTO { severity: "error"|"warning"|"info"|"hint", line, column, endLine, endColumn, message, source?: string }`

Hover, definition, and format stay on **C-EH** RPC plus existing chrome:

- Hover: Host asks EH; UI shows a portrait overlay (RN, 44 dp close). Payload is `Json` from `executeCommand` (markdown/plain string). No `HoverDTO`.
- Definition: EH location → open via C-FILE if needed → C-EDITOR `goto`.
- Format: EH text edits applied through C-FILE / existing `load`; no `FormatDTO`.

If hover cannot be shown without a new WebView message, **stop** and extend C-EDITOR in the master-plan first.

## Vendor sources

Wrap / inject; do not fork:

- `vendor/vscode/src/vs/workbench/api/common/extHostLanguageFeatures.ts`
- `vendor/vscode/src/vs/workbench/api/browser/mainThreadLanguageFeatures.ts`
- `vendor/vscode/src/vs/workbench/api/common/extHost.protocol.ts` (`MainThreadLanguageFeatures` / `ExtHostLanguageFeatures`)
- `vendor/vscode/src/vs/workbench/api/common/extHostTypeConverters.ts`
- `vendor/vscode/src/vs/editor/common/languages.ts`
- `vendor/vscode/src/vs/editor/common/services/languageFeatures.ts` (and `vs/editor` suggest / hover / gotoSymbol / format contribs as **types and provider registries**, not as DOM)

A `patches/*.patch` only if a MainThread constructor is sealed against Android injection; name the file and why.

## Acceptance criteria

1. **Given** `G-EH` and a fixture extension that registers a completion provider on the open language, **when** A1 types in Monaco and the WebView sends `complete`, **then** Host replies `completions` with at least one `CompletionDTO` whose `insertText` is what the extension provided.
2. **Given** that fixture also registers hover, **when** A1 runs `editor.action.showHover` at the cursor, **then** a portrait overlay shows the hover text and dismisses on scrim / Escape / back without breaking IME in Monaco.
3. **Given** a fixture definition at a known line, **when** A1 runs `editor.action.revealDefinition`, **then** the editor `goto` that line (and opens the file via C-FILE when it is another in-tree uri).
4. **Given** a fixture format provider, **when** A1 runs `editor.action.formatDocument`, **then** the buffer matches the provider edit and Monaco reloads via existing `load`.
5. **Given** EH `state !== "ready"` or the customer still rejecting, **when** A1 requests complete/hover/definition/format, **then** the editor stays editable, no crash, and the user sees a clear empty/unavailable result (fail closed). No standalone LSP process is spawned from Hermes.

## Examples of done

- **UI:** Portrait phone, fixture `*.fixture` (or equivalent) open; typing triggers the suggest widget in Monaco from C-EDITOR `completions`; status/overlay can show hover; definition jumps with `goto`.
- **API:** Web `{ type: "complete", requestId: 1, position: { line: 1, column: 3 } }` → Host `{ type: "completions", requestId: 1, items: [{ label: "hello", insertText: "hello" }] }`.
- **Native / EH:** Sidecar still `ExtHostStatusDTO.state === "ready"`; fixture extension activated; log shows MainThreadLanguageFeatures RPC (provideCompletionItems / provideHover / provideDefinition / provideDocumentFormattingEdits) — not a BRcode LSP client.

## Definition of done

- [ ] Acceptance criteria pass
- [ ] Published outputs match C-EDITOR `CompletionDTO` / `MarkerDTO` (no silent field rename)
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`
- [ ] No custom LSP client, no `vscode-languageclient` in the RN bundle, no new C-EDITOR message types

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-EH (assumed) | Core/06 | Sidecar ready before this leaf runs |
| Wave 5 language | Jest: Host maps fixture completion → `CompletionDTO[]`; emulator API 34+: complete **or** hover from fixture EH extension | Wave 5 exit: “hover or completion from a fixture EH extension”; diagnostics squiggles use C-EDITOR `diagnostics` |
| Regression | Emulator | Open folder, edit, save, palette dismiss (scrim / Escape / back) still work |

## Integration gate (what the next plan may assume)

- `MainThreadLanguageFeatures` is implemented for completion, hover, definition, and document format; other language features may remain `NotImplemented`.
- Monaco suggest is driven only by C-EDITOR `complete` / `completions`.
- `MarkerDTO[]` pushed to the WebView are the same shape `Languages/02` lists in Problems.
- UI still does not import `vs/*`. Debug (`C-EDITOR` breakpoints) and later code-actions UI may assume this routing exists.

## Out of scope

- Problems view and Output channels — `Languages/02-diagnostics-output.md`
- Code actions, folding, inlay hints, call/type hierarchy, rename UI — later; keep `NotImplemented` until a master-plan contract exists
- Extension install UI — `Extensions/01-management.md`; this leaf uses a fixture already in `extensionsDir`
- Debug adapters — `Debug/01-debug-session.md`
- Custom LSP client in Host or Hermes

## Stop if

Stack change (Expo, Flutter, embedding `workbench.desktop.main` as UI), editing `vendor/vscode` in-tree instead of injection/`patches/`, running EH on Hermes, or adding a BRcode-owned LSP client / new completion wire format beside C-EDITOR and C-EH.
