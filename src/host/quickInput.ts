/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {create} from 'zustand';
import {whenScreenFree} from '../services/panels';

export type PickItem = {handle: number; label: string; description?: string; detail?: string; picked?: boolean};

export type Prompt =
  | {kind: 'pick'; title?: string; placeHolder?: string; canPickMany: boolean; items: PickItem[]; resolve: (v: number | number[] | undefined) => void}
  | {kind: 'input'; title?: string; prompt?: string; placeHolder?: string; value?: string; password: boolean; resolve: (v: string | undefined) => void};

export type ExtensionPromptState = {
  prompt?: Prompt;
  progress: Record<number, {title?: string; message?: string}>;
};

export const useExtensionPrompts = create<ExtensionPromptState>(() => ({progress: {}}));

const ICON = /\$\([\w-]+\)\s*/g;

function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

// A new prompt replaces the open one, and waits until no app panel (Device Check, palette) is on screen.
async function open<T>(make: (resolve: (v: T | undefined) => void) => Prompt): Promise<T | undefined> {
  useExtensionPrompts.getState().prompt?.resolve(undefined);
  useExtensionPrompts.setState({prompt: undefined});
  await whenScreenFree();
  useExtensionPrompts.getState().prompt?.resolve(undefined);
  return new Promise(resolve => useExtensionPrompts.setState({prompt: make(resolve as never)}));
}

export function quickPick(args: unknown): Promise<number | number[] | undefined> {
  const a = (args ?? {}) as Record<string, unknown>;
  const items = (Array.isArray(a.items) ? a.items : [])
    .filter((i): i is PickItem => typeof i?.handle === 'number' && typeof i?.label === 'string')
    .map(i => ({...i, label: i.label.replace(ICON, '')}));
  return open<number | number[]>(resolve => ({
    kind: 'pick',
    title: text(a.title),
    placeHolder: text(a.placeHolder),
    canPickMany: a.canPickMany === true,
    items,
    resolve,
  }));
}

export function inputBox(args: unknown): Promise<string | undefined> {
  const a = (args ?? {}) as Record<string, unknown>;
  return open<string>(resolve => ({
    kind: 'input',
    title: text(a.title),
    prompt: text(a.prompt),
    placeHolder: text(a.placeHolder),
    value: text(a.value),
    password: a.password === true,
    resolve,
  }));
}

export function progress(args: unknown): void {
  const a = (args ?? {}) as {handle?: unknown; title?: unknown; message?: unknown; done?: unknown};
  if (typeof a.handle !== 'number') {
    return;
  }
  const handle = a.handle;
  useExtensionPrompts.setState(state => {
    const next = {...state.progress};
    if (a.done === true) {
      delete next[handle];
    } else {
      next[handle] = {
        title: text(a.title) ?? next[handle]?.title,
        message: text(a.message) ?? next[handle]?.message,
      };
    }
    return {progress: next};
  });
}
