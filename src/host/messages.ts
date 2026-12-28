/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {ToastAndroid} from 'react-native';
import {useExtensionFocus} from '../services/extensionFocus';
import {open, text, who} from './quickInput';

const SEVERITY = {1: 'info', 2: 'warning', 3: 'error'} as const;

/** Info without buttons shows a toast. Info with buttons, warning and error wait as an attention item until the user opens them. */
export async function showMessage(
  args: unknown,
  toast: (text: string, duration: number) => void = ToastAndroid.show,
): Promise<number | undefined> {
  const a = (args ?? {}) as Record<string, unknown>;
  const message = text(a.message) ?? '';
  const {extensionId, extensionName} = who(a);
  const severity = SEVERITY[a.severity as 1 | 2 | 3] ?? 'info';
  const items = (Array.isArray(a.items) ? a.items : []).filter(
    (i): i is {title: string; handle: number} => typeof i?.handle === 'number' && typeof i?.title === 'string',
  ).map(i => ({...i, title: text(i.title, 120) ?? ''}));
  if (severity === 'info' && !items.length) {
    toast(`${extensionName}: ${message}`, ToastAndroid.LONG);
    return undefined;
  }
  const detail = text(a.detail);
  if (extensionId && useExtensionFocus.getState().extensionsOpen) {
    useExtensionFocus.getState().focus(extensionId);
  }
  let answer!: (handle: number) => void;
  const answeredInList = new Promise<number>(resolve => (answer = resolve));
  const actions = items.map(i => ({title: i.title, run: () => answer(i.handle)}));
  const shown = open<number>(
    {extensionId, extensionName, kind: 'message', severity, reason: detail ? `${message}\n${detail}` : message, ...(actions.length ? {actions} : {})},
    resolve => ({kind: 'message', extensionName, reason: message, detail, items, resolve}),
  );
  return Promise.race([answeredInList, shown]);
}
