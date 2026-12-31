/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useSyncExternalStore} from 'react';
import {contributeCommand} from '../../core/commands';
import {useKeyboardInset} from '../layout';
import {dismissHint, showHint} from '../overlays/hint';
import {MODIFIERS, type Modifier} from './keys';
import {expectKeyboard, isSuppressed, keyboardHeight, lift, thinBar} from './physical';

export type Surface = 'none' | 'editor' | 'terminal' | 'webview' | 'input';
/** Readies the focused surface for the IME. 'deferred': the surface calls raise() itself once it is ready. */
export type Opener = () => void | 'deferred';
/** One press for the focused surface: a DOM key name, or typed text, with the held modifiers. */
export type Stroke = {key: string; mods: Modifier[]; text?: boolean};
export type Target = (stroke: Stroke) => void;
export type ModifierState = 'off' | 'armed' | 'locked';
export type KeyboardState = {surface: Surface; visible: boolean; modifiers: Record<Modifier, ModifierState>};

export const TOGGLE_KEYBOARD_COMMAND_ID = 'brcode.keyboard.toggle';

const LOCK_WINDOW_MS = 300;
const BLUR_GRACE_MS = 200;
const NO_MODIFIERS: KeyboardState['modifiers'] = {ctrl: 'off', alt: 'off', shift: 'off'};

let state: KeyboardState = {surface: 'none', visible: false, modifiers: NO_MODIFIERS};
let opener: Opener | undefined;
let blurTimer: ReturnType<typeof setTimeout> | undefined;
let target: Target | undefined;
const armedAt: Partial<Record<Modifier, number>> = {};
const listeners = new Set<() => void>();
/** The tap hint shows once per focus session. */
let tapHinted = false;
let hintId: number | undefined;
/** Closes only the tap hint, never another feature's hint. */
const dropTapHint = () => hintId !== undefined && dismissHint(hintId);

function endTapHintSession(): void {
  tapHinted = false;
  dropTapHint();
}

const native = (): {showKeyboard(): void; hideKeyboard(): void} => require('../../../specs/NativeBRCoreApp').default;

function update(next: Partial<KeyboardState>): void {
  const merged = {...state, ...next};
  if (merged.surface === state.surface && merged.visible === state.visible && merged.modifiers === state.modifiers) {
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

export function setFocus(surface: Surface, open?: Opener, send?: Target): void {
  clearTimeout(blurTimer);
  opener = open;
  target = send;
  if (surface !== state.surface) {
    endTapHintSession();
  }
  update({surface});
}

/**
 * A late blur from a surface that already lost the focus to another changes nothing. The surface
 * goes to 'none' only after BLUR_GRACE_MS: moving between surfaces (the WebView reports its focus
 * about 50 ms after the terminal's blur) must not hide the bar for a few frames.
 */
export function clearFocus(surface: Surface): void {
  if (state.surface === surface) {
    opener = undefined;
    target = undefined;
    endTapHintSession();
    clearTimeout(blurTimer);
    blurTimer = setTimeout(() => update({surface: 'none'}), BLUR_GRACE_MS);
  }
}

export const getTarget = (): Target | undefined => target;

function setModifiers(next: Partial<KeyboardState['modifiers']>): void {
  if (MODIFIERS.some(m => next[m] !== undefined && next[m] !== state.modifiers[m])) {
    update({modifiers: {...state.modifiers, ...next}});
  }
}

/** Off arms one key; a second tap inside the lock window locks; any later tap releases. */
export function tapModifier(mod: Modifier): void {
  const now = Date.now();
  const current = state.modifiers[mod];
  if (current === 'off') {
    armedAt[mod] = now;
    setModifiers({[mod]: 'armed'});
  } else {
    setModifiers({[mod]: current === 'armed' && now - (armedAt[mod] ?? 0) <= LOCK_WINDOW_MS ? 'locked' : 'off'});
  }
}

export const lockModifier = (mod: Modifier): void => setModifiers({[mod]: 'locked'});

/** A key used the one-shot modifiers; locked ones stay. */
export function releaseArmed(): void {
  setModifiers(Object.fromEntries(MODIFIERS.filter(m => state.modifiers[m] === 'armed').map(m => [m, 'off'])));
}

/** The modifiers for one key; releases the armed ones. */
export function takeModifiers(): Modifier[] {
  const held = MODIFIERS.filter(m => state.modifiers[m] !== 'off');
  releaseArmed();
  return held;
}

/** R5: always on the editor and terminal, elsewhere only above the keyboard. */
export const barVisible = ({surface, visible}: KeyboardState): boolean =>
  surface === 'editor' || surface === 'terminal' || (visible && surface !== 'none');

export const useKeyboardState = (): KeyboardState => useSyncExternalStore(subscribe, getKeyboardState);

export const useBarVisible = (): boolean => useSyncExternalStore(subscribe, () => barVisible(state));

export const raise = (): void => native().showKeyboard();

function openSurface(): void {
  if (opener?.() !== 'deferred') {
    raise();
  }
}

/** A gesture that opens the keyboard. */
export function show(): void {
  expectKeyboard();
  openSurface();
}

/** The user asked for the keyboard itself: the button, "Toggle Keyboard" or three taps. */
export function ask(): void {
  lift();
  // With no field in use nothing opens, and Android is not the cause.
  if (state.surface !== 'none') {
    expectKeyboard(true);
  }
  openSurface();
}

/** For a dialog that takes the keyboard: how to give it back to the editor or terminal that has it now. */
export function captureKeyboard(): (() => void) | undefined {
  const held = opener;
  if (!state.visible || (state.surface !== 'editor' && state.surface !== 'terminal')) {
    return undefined;
  }
  return () => {
    if (held?.() !== 'deferred') {
      raise();
    }
  };
}

export function hide(): void {
  native().hideKeyboard();
}

export function toggle(): void {
  if (state.visible && !thinBar()) {
    hide();
  } else {
    ask();
  }
}

export const TAP_HINT = {
  message: 'Tap twice to open the keyboard',
  more: `You can change this in [Settings](command:workbench.action.openSettings?${encodeURIComponent('["brcode.keyboard.openOn"]')}).`,
};

/** A single tap on `surface` at window y (dp) that did not open the keyboard (openOn doubleTap). */
export function showTapHint(surface: Surface, y: number): void {
  if (state.visible || state.surface !== surface || tapHinted || isSuppressed()) {
    return;
  }
  tapHinted = true;
  hintId = showHint({...TAP_HINT, y});
}

export function useKeyboardVisibility(): void {
  const inset = useKeyboardInset();
  useEffect(() => {
    update({visible: inset > 0});
    keyboardHeight(inset);
    if (inset > 0) {
      dropTapHint();
    }
  }, [inset]);
}

export function contributeToggleCommand(): void {
  contributeCommand({id: TOGGLE_KEYBOARD_COMMAND_ID, title: 'Toggle Keyboard'}, async () => toggle());
}
