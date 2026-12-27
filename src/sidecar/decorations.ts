/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */
import type {MainThreadHandlers} from './protocol';

// Text editor decorations of the one shown editor (MainThreadTextEditors decoration methods).
//
// Sidecar -> Hermes: {type:'decorations', items: [{key, options: IDecorationRenderOptions, ranges: [{range: Range, renderOptions?}]}]}
// The message always holds the full set for the shown document; the page replaces what it drew.
// Range is 1-based {startLine, startColumn, endLine, endColumn}.

type Handler = (...args: any[]) => unknown;
type Range = {startLine: number; startColumn: number; endLine: number; endColumn: number};
type IRange = {startLineNumber: number; startColumn: number; endLineNumber: number; endColumn: number};
type Ranges = {range: Range; renderOptions?: unknown}[];

const types = new Map<string, unknown>();
// Only types with at least one range have an entry.
const sets = new Map<string, Ranges>();
let emitSet: (() => void) | undefined;

const fromIRange = (r: IRange): Range => ({startLine: r.startLineNumber, startColumn: r.startColumn, endLine: r.endLineNumber, endColumn: r.endColumn});

/** The shown editor changed or went away: decorations belong to its document, so the page gets an empty set. */
export function clearDecorations(): void {
  if (sets.size) {
    sets.clear();
    emitSet?.();
  }
}

export function decorationHandlers(emit: (msg: Record<string, unknown>) => void, isShown: (id: string) => boolean): MainThreadHandlers {
  emitSet = () => emit({type: 'decorations', items: [...sets].map(([key, ranges]) => ({key, options: types.get(key), ranges}))});
  // shortcut: the editor id is fixed, so a set sent for the previous document just before a switch can land on the new one; upgrade with one id per shown document.
  const setRanges = (id: string, key: string, ranges: Ranges) => {
    if (!isShown(id) || !types.has(key)) {
      return;
    }
    if (ranges.length) {
      sets.set(key, ranges);
    } else if (!sets.delete(key)) {
      return;
    }
    emitSet?.();
  };
  return {
    'MainThreadTextEditors.$registerTextEditorDecorationType': (_extensionId: unknown, key: string, options: unknown) => void types.set(key, options),
    'MainThreadTextEditors.$removeTextEditorDecorationType': (key: string) => {
      types.delete(key);
      if (sets.delete(key)) {
        emitSet?.();
      }
    },
    // shortcut: hoverMessage is dropped; upgrade when the page shows decoration hovers.
    'MainThreadTextEditors.$trySetDecorations': (id: string, key: string, items: {range: IRange; renderOptions?: unknown}[]) =>
      setRanges(id, key, items.map(item => ({range: fromIRange(item.range), ...(item.renderOptions ? {renderOptions: item.renderOptions} : {})}))),
    // Flat [startLine, startColumn, endLine, endColumn, ...], 1-based, as extHostTextEditor builds it.
    'MainThreadTextEditors.$trySetDecorationsFast': (id: string, key: string, flat: number[]) => {
      const ranges: Ranges = [];
      for (let i = 0; i + 3 < flat.length; i += 4) {
        ranges.push({range: {startLine: flat[i], startColumn: flat[i + 1], endLine: flat[i + 2], endColumn: flat[i + 3]}});
      }
      setRanges(id, key, ranges);
    },
  };
}
