/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useSyncExternalStore} from 'react';
import type {Json} from '../../core/commands';

/**
 * A small popup near a point of the window. `more` is shown behind a "More" toggle and may hold
 * VS Code-style command links: `[Settings](command:workbench.action.openSettings?["query"])`.
 */
export type HintSpec = {message: string; more?: string; y: number; durationMs?: number};
export type Hint = HintSpec & {id: number};
export type HintPart = {text: string; command?: string; args?: Json[]};

let hint: Hint | null = null;
let lastId = 0;
const listeners = new Set<() => void>();

const emit = () => listeners.forEach(listener => listener());

/** Replaces any hint up; returns its id for dismissHint. */
export function showHint(spec: HintSpec): number {
  hint = {...spec, id: ++lastId};
  emit();
  return hint.id;
}

/** Without an id, closes whatever hint is up. */
export function dismissHint(id?: number): void {
  if (hint && (id === undefined || hint.id === id)) {
    hint = null;
    emit();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useHint = (): Hint | null => useSyncExternalStore(subscribe, () => hint);

const LINK = /\[([^\]]+)\]\(command:([\w.-]+)(?:\?([^)]*))?\)/g;

function linkArgs(raw: string | undefined): Json[] | undefined {
  if (!raw) {
    return undefined;
  }
  try {
    const parsed: Json = JSON.parse(decodeURIComponent(raw));
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return undefined;
  }
}

/** Splits text into plain runs and command links. */
export function parseHintText(text: string): HintPart[] {
  const parts: HintPart[] = [];
  let at = 0;
  for (const m of text.matchAll(LINK)) {
    if (m.index > at) {
      parts.push({text: text.slice(at, m.index)});
    }
    parts.push({text: m[1], command: m[2], args: linkArgs(m[3])});
    at = m.index + m[0].length;
  }
  if (at < text.length) {
    parts.push({text: text.slice(at)});
  }
  return parts;
}
