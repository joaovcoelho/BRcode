/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect} from 'react';
import {contributeCommand} from '../../core/commands';
import {useKeyboardInset} from '../layout';

export type Surface = 'none' | 'editor' | 'terminal' | 'webview' | 'input';
/** Readies the focused surface for the IME. 'deferred': the surface calls raise() itself once it is ready. */
export type Opener = () => void | 'deferred';
export type KeyboardState = {surface: Surface; visible: boolean};

export const TOGGLE_KEYBOARD_COMMAND_ID = 'brcode.keyboard.toggle';

let state: KeyboardState = {surface: 'none', visible: false};
let opener: Opener | undefined;
const listeners = new Set<() => void>();

const native = (): {showKeyboard(): void; hideKeyboard(): void} => require('../../../specs/NativeBRCoreApp').default;

function update(next: Partial<KeyboardState>): void {
  const merged = {...state, ...next};
  if (merged.surface === state.surface && merged.visible === state.visible) {
    return;
  }
  state = merged;
  listeners.forEach(listener => listener());
}

export const getKeyboardState = (): KeyboardState => state;

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setFocus(surface: Surface, open?: Opener): void {
  opener = open;
  update({surface});
}

/** A late blur from a surface that already lost the focus to another changes nothing. */
export function clearFocus(surface: Surface): void {
  if (state.surface === surface) {
    opener = undefined;
    update({surface: 'none'});
  }
}

export const raise = (): void => native().showKeyboard();

export function show(): void {
  if (opener?.() !== 'deferred') {
    raise();
  }
}

export function hide(): void {
  native().hideKeyboard();
}

export function toggle(): void {
  if (state.visible) {
    hide();
  } else {
    show();
  }
}

export function useKeyboardVisibility(): void {
  const inset = useKeyboardInset();
  useEffect(() => update({visible: inset > 0}), [inset]);
}

export function contributeToggleCommand(): void {
  contributeCommand({id: TOGGLE_KEYBOARD_COMMAND_ID, title: 'Toggle Keyboard'}, async () => toggle());
}
