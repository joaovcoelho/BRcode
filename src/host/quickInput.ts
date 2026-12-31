/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {create} from 'zustand';
import {safeName, safeText} from '../services/extensionName';
import {cancelRequests, whenScreenFree, whenUserAsks, type ExtensionRequest} from '../services/panels';

export type PickItem = {handle: number; label: string; description?: string; detail?: string; alwaysShow?: boolean};
export type Separator = {separator: true; label: string};
export type QuickInputEvent = {event: 'value'; value: string} | {event: 'selection'; handles: number[]} | {event: 'accept'} | {event: 'button'; handle: number} | {event: 'hide'};
export type SendEvent = (event: QuickInputEvent) => void;

/** What the card shows of a quick pick or input box; the sidecar sends it whole on every change. */
type QuickInputView = {
  id: number;
  extensionName: string;
  reason: string;
  title?: string;
  step?: number;
  totalSteps?: number;
  back: boolean;
  busy: boolean;
  enabled: boolean;
  validation?: {message: string; severity: number};
  placeHolder?: string;
  /** Set only when the extension changed it; the card owns what the user types. */
  value?: string;
  send: SendEvent;
};

export type Prompt =
  | (QuickInputView & {kind: 'pick'; canPickMany: boolean; items: (PickItem | Separator)[]; selected: number[]; /** The filter field shows from this many rows. */ filterFrom?: number})
  | {kind: 'message'; extensionName: string; reason: string; detail?: string; items: {title: string; handle: number}[]; resolve: (v: number | undefined) => void}
  | (QuickInputView & {kind: 'input'; prompt?: string; password: boolean});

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
  make: (resolve: (v: T | undefined) => void) => Prompt | undefined,
): Promise<T | undefined> {
  if (!(await whenUserAsks(request))) {
    return undefined;
  }
  await whenScreenFree();
  while (useExtensionPrompts.getState().prompt) {
    await whenNoPrompt();
    await whenScreenFree();
  }
  return new Promise(resolve => {
    const prompt = make(resolve as never);
    if (prompt) {
      useExtensionPrompts.setState({prompt});
    } else {
      resolve(undefined);
    }
  });
}

// Latest state of each card the sidecar owns. A card closed here stays in `closed`, so a late update cannot reopen it.
const sessions = new Map<number, Record<string, unknown>>();
const closed = new Set<number>();

const SEVERITIES = [1, 2, 3];

function view(a: Record<string, unknown>, send: SendEvent): Omit<QuickInputView, 'reason'> {
  const buttons = Array.isArray(a.buttons) ? a.buttons : [];
  const message = text(a.validationMessage);
  return {
    id: a.id as number,
    extensionName: safeName(text(a.extensionName) ?? UNKNOWN_EXTENSION),
    title: text(a.title),
    step: typeof a.step === 'number' ? a.step : undefined,
    totalSteps: typeof a.totalSteps === 'number' ? a.totalSteps : undefined,
    back: buttons.some(b => b?.handle === -1),
    busy: a.busy === true,
    enabled: a.enabled !== false,
    validation: message ? {message, severity: SEVERITIES.includes(a.severity as number) ? (a.severity as number) : 3} : undefined,
    placeHolder: text(a.placeHolder),
    value: typeof a.value === 'string' ? a.value : undefined,
    send,
  };
}

type Card = Extract<Prompt, {kind: 'pick' | 'input'}>;

function pickPrompt(a: Record<string, unknown>, send: SendEvent): Card {
  const items = (Array.isArray(a.items) ? a.items : []).flatMap((i): (PickItem | Separator)[] => {
    if (i?.separator === true && typeof i.label === 'string') {
      return [{separator: true, label: safeText(i.label, LABEL_MAX)}];
    }
    if (typeof i?.handle !== 'number' || typeof i?.label !== 'string') {
      return [];
    }
    return [{
      handle: i.handle,
      label: safeText(i.label.replace(ICON, ''), LABEL_MAX),
      description: text(i.description, LABEL_MAX),
      detail: text(i.detail, LABEL_MAX),
      alwaysShow: i.alwaysShow === true,
    }];
  });
  const base = view(a, send);
  return {
    ...base,
    kind: 'pick',
    reason: text(a.title) || text(a.placeHolder) || 'Choose an option',
    canPickMany: a.canPickMany === true,
    items,
    selected: (Array.isArray(a.selected) ? a.selected : []).filter((h): h is number => typeof h === 'number'),
  };
}

function inputPrompt(a: Record<string, unknown>, send: SendEvent): Card {
  const password = a.password === true;
  const base = view(a, send);
  return {
    ...base,
    kind: 'input',
    reason: text(a.prompt) || text(a.title) || text(a.placeHolder) || (password ? 'Enter a password' : 'Enter text'),
    prompt: text(a.prompt),
    password,
    value: password ? undefined : base.value,
  };
}

/** Closes the card with that id here; the sidecar already knows. */
function drop(id: number): void {
  sessions.delete(id);
  closed.add(id);
  cancelRequests(r => r.cardId === id);
  useExtensionPrompts.setState(s => ((s.prompt as {id?: number} | undefined)?.id === id ? {prompt: undefined} : s));
}

/** A card is gone: the app dismissed it, so the sidecar must hear it too. */
export function dismissCard(prompt: {id: number; send: SendEvent}): void {
  prompt.send({event: 'hide'});
  drop(prompt.id);
}

/** Host restart: no card of the old host can be answered. */
export function clearPrompts(): void {
  sessions.clear();
  closed.clear();
  cancelRequests(r => r.cardId !== undefined);
  useExtensionPrompts.setState({prompt: undefined});
}

async function card(args: unknown, sender: Sender, build: (a: Record<string, unknown>, send: SendEvent) => Card): Promise<void> {
  const a = (args ?? {}) as Record<string, unknown>;
  const id = a.id;
  if (typeof id !== 'number' || closed.has(id)) {
    return;
  }
  if (a.closed === true) {
    drop(id);
    return;
  }
  const send: SendEvent = event => sender(id, event);
  const known = sessions.has(id);
  sessions.set(id, a);
  if (known) {
    useExtensionPrompts.setState(s => ((s.prompt as {id?: number} | undefined)?.id === id ? {prompt: build(a, send)} : s));
    return;
  }
  const first = build(a, send);
  const password = first.kind === 'input' && first.password;
  const request: ExtensionRequest = {...who(a), cardId: id, kind: first.kind === 'pick' ? 'pick' : password ? 'password' : 'text', reason: first.reason};
  const opened = await open<boolean>(request, resolve => {
    const prompt = sessions.has(id) ? build(sessions.get(id)!, send) : undefined;
    resolve(prompt ? true : undefined);
    return prompt;
  });
  if (!opened && sessions.has(id)) {
    dismissCard({id, send});
  }
}

type Sender = (id: number, event: QuickInputEvent) => void;

export const quickPick = (args: unknown, send: Sender) => card(args, send, pickPrompt);

export const inputBox = (args: unknown, send: Sender) => card(args, send, inputPrompt);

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
