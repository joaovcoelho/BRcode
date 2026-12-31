/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// While a physical keyboard is connected, the on-screen keyboard stays closed until the user asks for it.

import {useSyncExternalStore} from 'react';
import {DeviceEventEmitter} from 'react-native';
import {getConfiguration, onConfigurationChange, updateConfiguration} from '../../host/configuration';

export const ENABLED_SETTING = 'brcode.keyboard.physicalKeyboard.enabled';
export const DEVICES_SETTING = 'brcode.keyboard.physicalKeyboard.devices';

/** A shorter keyboard area is Android's thin bar, not a keyboard. */
const OPEN_DP = 100;
const ANSWER_MS = 600;
const LATE_MS = 2000;
const TAPS_MS = 1500;
const TAPS_DP = 48;

export type InputDevice = {name: string; external: boolean; isVirtual: boolean; letters: boolean};
export type Answers = {[name: string]: boolean};
export type Tap = {target: unknown; x: number; y: number; t: number};
export type Card = {kind: 'ask' | 'blocked'; name: string; y: number};
export type Physical = {devices: string[]; suppressed: boolean; card: Card | null; modals: readonly number[]};

export const isKeyboard = (d: InputDevice): boolean => d.external && !d.isVirtual && d.letters;

/** `taps`: the earlier ones that still count. Fired on the third within 1.5 s on one target, 48 dp apart at most. */
export function threeTaps(taps: Tap[], tap: Tap): {taps: Tap[]; fired: boolean} {
  const near = taps.filter(p => p.target === tap.target && tap.t - p.t <= TAPS_MS && Math.hypot(tap.x - p.x, tap.y - p.y) <= TAPS_DP);
  return near.length >= 2 ? {taps: [], fired: true} : {taps: [...near, tap], fired: false};
}

/** One box for each name: connected now, or answered. A new device is ticked. */
export const deviceEntries = (devices: string[], answers: Answers): {name: string; checked: boolean}[] =>
  [...new Set([...devices, ...Object.keys(answers)])].map(name => ({name, checked: answers[name] !== false}));

type App = {inputKeyboards(): InputDevice[]; openDeviceSetting(kind: string): Promise<void>};
const native = (): App => require('../../../specs/NativeBRCoreApp').default;

function setting(key: string): unknown {
  try {
    return getConfiguration(key);
  } catch {
    return null; // no services yet
  }
}

export function answersOf(value: unknown): Answers {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).filter((e): e is [string, boolean] => typeof e[1] === 'boolean'))
    : {};
}

let state: Physical = {devices: [], suppressed: false, card: null, modals: []};
let height = 0;
let lifted = false;
let keeping = false;
let taps: Tap[] = [];
let tapY = 0;
let pending: {timer: ReturnType<typeof setTimeout>; asked: boolean} | undefined;
/** The name to ask about once the keyboard is open. */
let question: string | undefined;
let blockedShown = false;
const listeners = new Set<() => void>();

export const getPhysical = (): Physical => state;

export function subscribePhysical(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const usePhysical = (): Physical => useSyncExternalStore(subscribePhysical, getPhysical);

export const isSuppressed = (): boolean => state.suppressed;

export const useSuppressed = (): boolean => useSyncExternalStore(subscribePhysical, isSuppressed);

/** Calls `change` at once when the flag turns: a page needs it before the next script it is sent. */
export function watchPageFlag(change: (flag: string) => void): () => void {
  let last = pageFlag();
  return subscribePhysical(() => {
    if (last !== pageFlag()) {
      last = pageFlag();
      change(last);
    }
  });
}

/** An open keyboard stays open: the page then holds no field closed. */
export const pageFlag = (): string =>
  `window.brcodePhysical=${state.suppressed};window.brcodeKeyboardUp=${state.suppressed && height >= OPEN_DP};true;`;

function update(next: Partial<Physical> = {}): void {
  state = {...state, ...next};
  const answers = state.devices.length ? answersOf(setting(DEVICES_SETTING)) : {};
  const keeps = state.devices.some(name => answers[name] !== false) && setting(ENABLED_SETTING) !== false;
  // A keyboard that is open when the rule starts stays until the user closes it.
  if (keeps && !keeping && height >= OPEN_DP) {
    lifted = true;
  }
  keeping = keeps;
  state = {...state, suppressed: keeps && !lifted};
  listeners.forEach(listener => listener());
}

function readDevices(): void {
  let devices: string[] = [];
  try {
    devices = native().inputKeyboards().filter(isKeyboard).map(d => d.name || 'Unnamed device');
  } catch {
    // no native module (tests)
  }
  if (!devices.length) {
    settle();
    lifted = false;
  }
  const gone = state.card && !devices.includes(state.card.name);
  update({devices, ...(gone && {card: null})});
}

export function watchKeyboards(): () => void {
  const event = DeviceEventEmitter.addListener('brcodeInputDevices', readDevices);
  const off = onConfigurationChange(() => update());
  readDevices();
  return () => {
    event.remove();
    off();
  };
}

function settle(): void {
  clearTimeout(pending?.timer);
  pending = undefined;
  question = undefined;
}

export function keyboardHeight(dp: number): void {
  const closed = height >= OPEN_DP && dp < OPEN_DP;
  height = dp;
  if (!state.devices.length) {
    lifted = false;
    return;
  }
  if (closed) {
    lifted = false;
    update();
  } else if (dp >= OPEN_DP) {
    if (question) {
      lifted = true;
    }
    const card: Card | null = question ? {kind: 'ask', name: question, y: tapY} : state.card?.kind === 'blocked' ? null : state.card;
    settle();
    // Also when nothing changes here: the pages are told that a keyboard is up.
    update({card});
  }
}

/** Android's thin bar is up: it counts as no keyboard. */
export const thinBar = (): boolean => state.devices.length > 0 && height > 0 && height < OPEN_DP;

/** The user asked for the keyboard: the rule is off until it closes. */
export function lift(): void {
  if (state.devices.length) {
    lifted = true;
    update();
  }
}

/** The keyboard should open now. If Android keeps it shut, say so: each time the user `asked`, else once a run. */
export function expectKeyboard(asked = false): void {
  if (!state.devices.length || height >= OPEN_DP || (pending?.asked && !asked)) {
    return;
  }
  clearTimeout(pending?.timer);
  const judge = () => {
    if (height >= OPEN_DP || !state.devices.length) {
      settle();
      return;
    }
    pending = undefined;
    lifted = false;
    const show = asked || !blockedShown;
    blockedShown ||= !asked;
    const answers = answersOf(setting(DEVICES_SETTING));
    const name = [...state.devices].reverse().find(n => answers[n] !== false) ?? state.devices[state.devices.length - 1];
    update(show ? {card: {kind: 'blocked', name, y: tapY}} : {});
  };
  // The thin bar is the answer. With nothing there yet the keyboard may only be slow, as in its first opening.
  const look = () => (height > 0 ? judge() : (pending = {asked, timer: setTimeout(judge, LATE_MS - ANSWER_MS)}));
  pending = {asked, timer: setTimeout(look, ANSWER_MS)};
}

/** A tap on a field, editor or terminal while the rule holds. True on the third: the caller then asks for the keyboard. */
export function physicalTap(target: unknown, x: number, y: number): boolean {
  const open = height >= OPEN_DP;
  if (!keeping || (lifted && !open)) {
    return false;
  }
  const next = threeTaps(taps, {target, x, y, t: Date.now()});
  taps = next.taps;
  tapY = y;
  if (!next.fired) {
    return false;
  }
  const answers = answersOf(setting(DEVICES_SETTING));
  const name = [...state.devices].reverse().find(n => answers[n] === undefined);
  if (!open) {
    question = name;
    return true;
  }
  // Another way opened it: it stays until closed, and nothing is left to ask of the surface.
  lifted = true;
  update(name === undefined ? {} : {card: {kind: 'ask', name, y}});
  return false;
}

export function closeCard(): void {
  question = undefined;
  update({card: null});
}

export async function answerKeyboard(keep: boolean): Promise<void> {
  const name = state.card?.name;
  if (name === undefined) {
    return;
  }
  const user = answersOf(setting(DEVICES_SETTING));
  closeCard();
  await updateConfiguration(DEVICES_SETTING, {...user, [name]: keep}, 'user');
}

export function openKeyboardSettings(): void {
  native()
    .openDeviceSetting('physicalKeyboard')
    .then(closeCard, () => {});
}

/** The card is drawn by the topmost dialog, which is its own window. */
export function modalShown(id: number): () => void {
  update({modals: [...state.modals, id]});
  return () => update({modals: state.modals.filter(m => m !== id)});
}
