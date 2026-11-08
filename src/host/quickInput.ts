/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {create} from 'zustand';
import {safeName, safeText} from '../services/extensionName';
import {whenScreenFree, whenUserAsks, type ExtensionRequest} from '../services/panels';

export type PickItem = {handle: number; label: string; description?: string; detail?: string; picked?: boolean};

export type Prompt =
  | {kind: 'pick'; extensionName: string; reason: string; title?: string; placeHolder?: string; canPickMany: boolean; items: PickItem[]; resolve: (v: number | number[] | undefined) => void}
  | {kind: 'message'; extensionName: string; reason: string; detail?: string; items: {title: string; handle: number}[]; resolve: (v: number | undefined) => void}
  | {kind: 'input'; extensionName: string; reason: string; title?: string; prompt?: string; placeHolder?: string; value?: string; password: boolean; resolve: (v: string | undefined) => void};

export type ExtensionPromptState = {
  prompt?: Prompt;
  progress: Record<number, {extensionName?: string; title?: string; message?: string}>;
};

export const useExtensionPrompts = create<ExtensionPromptState>(() => ({progress: {}}));

const ICON = /\$\([\w-]+\)\s*/g;
const TEXT_MAX = 300;
const LABEL_MAX = 120;

/** Text from the extension host, safe to show. */
export function text(value: unknown, max = TEXT_MAX): string | undefined {
  return typeof value === 'string' ? safeText(value, max) : undefined;
}

export function clearProgress(): void {
  useExtensionPrompts.setState({progress: {}});
}

export const UNKNOWN_EXTENSION = 'An extension';

export function who(a: Record<string, unknown>): Pick<ExtensionRequest, 'extensionId' | 'extensionName'> {
  return {extensionId: text(a.extensionId), extensionName: safeName(text(a.extensionName) ?? UNKNOWN_EXTENSION)};
}

const whenNoPrompt = () =>
  new Promise<void>(resolve => {
    const stop = useExtensionPrompts.subscribe(state => {
      if (!state.prompt) {
        stop();
        resolve();
      }
    });
  });

// One card at a time: a prompt waits, in order, until the one on screen is answered.
export async function open<T>(
  request: ExtensionRequest,
  make: (resolve: (v: T | undefined) => void) => Prompt,
): Promise<T | undefined> {
  if (!(await whenUserAsks(request))) {
    return undefined;
  }
  await whenScreenFree();
  while (useExtensionPrompts.getState().prompt) {
    await whenNoPrompt();
    await whenScreenFree();
  }
  return new Promise(resolve => useExtensionPrompts.setState({prompt: make(resolve as never)}));
}

export function quickPick(args: unknown): Promise<number | number[] | undefined> {
  const a = (args ?? {}) as Record<string, unknown>;
  const items = (Array.isArray(a.items) ? a.items : [])
    .filter((i): i is PickItem => typeof i?.handle === 'number' && typeof i?.label === 'string')
    .map(i => ({
      ...i,
      label: safeText(i.label.replace(ICON, ''), LABEL_MAX),
      description: text(i.description, LABEL_MAX),
      detail: text(i.detail, LABEL_MAX),
    }));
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
    value: typeof a.value === 'string' ? a.value : undefined,
    password,
    resolve,
  }));
}

export function progress(args: unknown): void {
  const a = (args ?? {}) as {handle?: unknown; extensionName?: unknown; title?: unknown; message?: unknown; done?: unknown};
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
        extensionName: text(a.extensionName, 60) ?? next[handle]?.extensionName,
        title: text(a.title) ?? next[handle]?.title,
        message: text(a.message) ?? next[handle]?.message,
      };
    }
    return {progress: next};
  });
}
