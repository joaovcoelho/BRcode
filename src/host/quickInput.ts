/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {create} from 'zustand';
import {safeName} from '../services/extensionName';
import {whenScreenFree, whenUserAsks, type ExtensionRequest} from '../services/panels';

export type PickItem = {handle: number; label: string; description?: string; detail?: string; picked?: boolean};

export type Prompt =
  | {kind: 'pick'; extensionName: string; reason: string; title?: string; placeHolder?: string; canPickMany: boolean; items: PickItem[]; resolve: (v: number | number[] | undefined) => void}
  | {kind: 'message'; extensionName: string; reason: string; detail?: string; items: {title: string; handle: number}[]; resolve: (v: number | undefined) => void}
  | {kind: 'input'; extensionName: string; reason: string; title?: string; prompt?: string; placeHolder?: string; value?: string; password: boolean; resolve: (v: string | undefined) => void};

export type ExtensionPromptState = {
  prompt?: Prompt;
  progress: Record<number, {title?: string; message?: string}>;
};

export const useExtensionPrompts = create<ExtensionPromptState>(() => ({progress: {}}));

const ICON = /\$\([\w-]+\)\s*/g;

export function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

export const UNKNOWN_EXTENSION = 'An extension';

export function who(a: Record<string, unknown>): Pick<ExtensionRequest, 'extensionId' | 'extensionName'> {
  return {extensionId: text(a.extensionId), extensionName: safeName(text(a.extensionName) ?? UNKNOWN_EXTENSION)};
}

export async function open<T>(
  request: ExtensionRequest,
  make: (resolve: (v: T | undefined) => void) => Prompt,
): Promise<T | undefined> {
  if (!(await whenUserAsks(request))) {
    return undefined;
  }
  await whenScreenFree();
  return new Promise(resolve => useExtensionPrompts.setState({prompt: make(resolve as never)}));
}

export function quickPick(args: unknown): Promise<number | number[] | undefined> {
  const a = (args ?? {}) as Record<string, unknown>;
  const items = (Array.isArray(a.items) ? a.items : [])
    .filter((i): i is PickItem => typeof i?.handle === 'number' && typeof i?.label === 'string')
    .map(i => ({...i, label: i.label.replace(ICON, '')}));
  const {extensionName} = who(a);
  const reason = text(a.title) || text(a.placeHolder) || 'Choose an option';
  return open<number | number[]>({...who(a), kind: 'pick', reason}, resolve => ({
    kind: 'pick',
    extensionName,
    reason,
    title: text(a.title),
    placeHolder: text(a.placeHolder),
    canPickMany: a.canPickMany === true,
    items,
    resolve,
  }));
}

export function inputBox(args: unknown): Promise<string | undefined> {
  const a = (args ?? {}) as Record<string, unknown>;
  const password = a.password === true;
  const {extensionName} = who(a);
  const reason = text(a.prompt) || text(a.title) || text(a.placeHolder) || (password ? 'Enter a password' : 'Enter text');
  return open<string>({...who(a), kind: password ? 'password' : 'text', reason}, resolve => ({
    kind: 'input',
    extensionName,
    reason,
    title: text(a.title),
    prompt: text(a.prompt),
    placeHolder: text(a.placeHolder),
    value: text(a.value),
    password,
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
