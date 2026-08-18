---
title: "<Plan title>"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: <N>
plan_id: <Folder/NN-slug>
---

# <Plan title>

## Goal

One paragraph. What a commuting developer can do when this plan is done. Additive on the current RN 0.87 host.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`.

## Depends on

- Plan IDs that must be Done (their **Integration gate** may be assumed).
- Contract IDs consumed (e.g. `C-FILE`, `C-HOST`).

## Inputs

Exact types/DTOs from the master-plan **Contract registry**. Quote the contract ID and the fields this plan reads. No extra fields required of producers.

## Outputs

Exact types/DTOs this plan publishes. Downstream plans may depend only on what is listed here. Name the contract ID this plan **produces** or **extends**.

## Vendor sources

Repo-relative paths under `vendor/vscode/src/vs/...` that this plan wraps or implements. Do not fork those files; inject or patch via `patches/` only if injection is impossible (justify in the plan).

## Acceptance criteria

Given / When / Then. Minimum 4. Portrait phone is the default actor. Include one failure path.

## Examples of done

Concrete, observable on emulator API 34+ or in Jest:

- UI: screenshot-level description (what is on screen).
- API: example JSON / DTO round-trip.
- Native: log line, file on disk, or process that must exist.

## Definition of done

Checklist. Must include:

- [ ] Acceptance criteria pass
- [ ] Published outputs match the named contracts (no silent field rename)
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-... | Jest file or emulator step | ... |

## Integration gate (what the next plan may assume)

Bullet list of invariants that remain true after this plan. If a later plan needs more, it must extend the contract in the master-plan first.

## Out of scope

Explicit. Point to the plan that owns the deferred work.

## Stop if

Stack change (Expo, Flutter, embedding the desktop workbench DOM), or editing `vendor/vscode` in-tree instead of injection/`patches/`.
