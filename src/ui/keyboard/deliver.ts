/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {getTarget, takeModifiers, tapModifier, toggle, type Stroke} from './controller';
import type {Key, Modifier} from './keys';

const CHORD = /^((?:(?:Ctrl|Alt|Shift)\+)+)(.+)$/;

/** A key, text or snippet key as a stroke; a chord such as `Ctrl+c` adds its modifiers to the held ones. */
export function toStroke(key: Key, held: Modifier[]): Stroke {
  if (key.kind !== 'key') {
    return {key: key.value, mods: held, text: true};
  }
  const chord = CHORD.exec(key.value);
  if (!chord) {
    return {key: key.value, mods: held};
  }
  const own = chord[1].toLowerCase().split('+').filter(Boolean) as Modifier[];
  return {key: chord[2], mods: [...new Set([...held, ...own])]};
}

/** A bar or sheet key press, sent to the focused surface. */
export function deliver(key: Key): void {
  switch (key.kind) {
    case 'key':
    case 'text':
    case 'snippet':
      getTarget()?.(toStroke(key, takeModifiers()));
      break;
    case 'modifier':
      tapModifier(key.value as Modifier);
      break;
    case 'keyboard':
      toggle();
      break;
    case 'command':
      // Lazy: host/commands loads the workbench services.
      void require('../../host/commands').executeCommand(key.value);
      break;
  }
}

const SEQUENCES: {[key: string]: string} = {
  Escape: '\x1b',
  Tab: '\t',
  Enter: '\r',
  ArrowUp: '\x1b[A',
  ArrowDown: '\x1b[B',
  ArrowRight: '\x1b[C',
  ArrowLeft: '\x1b[D',
  Home: '\x1b[H',
  End: '\x1b[F',
  Insert: '\x1b[2~',
  Delete: '\x1b[3~',
  PageUp: '\x1b[5~',
  PageDown: '\x1b[6~',
  F1: '\x1bOP',
  F2: '\x1bOQ',
  F3: '\x1bOR',
  F4: '\x1bOS',
  F5: '\x1b[15~',
  F6: '\x1b[17~',
  F7: '\x1b[18~',
  F8: '\x1b[19~',
  F9: '\x1b[20~',
  F10: '\x1b[21~',
  F11: '\x1b[23~',
  F12: '\x1b[24~',
};

/** A text or snippet key such as `Insert` is typed as written, never read as the key of that name. */
const isLiteral = ({key, text}: {key: string; text?: boolean}) => !!text && key.length > 1;

/** PTY bytes of a key where Termux cannot build them: the line-mode terminal and typed text. */
export function terminalKeyBytes(key: string, mods: Modifier[] = [], text?: boolean): string {
  const literal = isLiteral({key, text});
  let bytes = literal ? key : SEQUENCES[key] ?? key;
  if (mods.includes('ctrl') && /^[a-z[\\\]^_]$/i.test(key)) {
    bytes = String.fromCharCode(key.toUpperCase().charCodeAt(0) & 31);
  } else if (mods.includes('shift')) {
    bytes = key === 'Tab' && !literal ? '\x1b[Z' : key.length === 1 ? key.toUpperCase() : bytes;
  }
  return mods.includes('alt') ? `\x1b${bytes}` : bytes;
}

/** android.view.KeyEvent codes. */
const KEYCODES: {[key: string]: number} = {
  ArrowUp: 19,
  ArrowDown: 20,
  ArrowLeft: 21,
  ArrowRight: 22,
  Tab: 61,
  Enter: 66,
  PageUp: 92,
  PageDown: 93,
  Escape: 111,
  Delete: 112,
  Home: 122,
  End: 123,
  Insert: 124,
  ...Object.fromEntries(Array.from({length: 12}, (_, i) => [`F${i + 1}`, 131 + i])),
};

const BITS: Record<Modifier, number> = {ctrl: 1, alt: 2, shift: 4};

/** A letter or digit has a key code too, needed only to carry modifiers. */
function keyCodeOf(stroke: Stroke): number | undefined {
  const {key, mods} = stroke;
  if (isLiteral(stroke)) {
    return undefined;
  }
  if (KEYCODES[key]) {
    return KEYCODES[key];
  }
  if (!mods.length || !/^[a-z0-9]$/i.test(key)) {
    return undefined;
  }
  const code = key.toUpperCase().charCodeAt(0);
  return code >= 65 ? code - 65 + 29 : code - 48 + 7;
}

/** Keys go to Termux by key code (it knows application cursor mode); other text goes to the PTY. */
export function sendNativeKey(
  stroke: Stroke,
  view: {sendKey: (keyCode: number, mods: number) => void; write: (bytes: string) => void},
): void {
  const code = keyCodeOf(stroke);
  if (code === undefined) {
    view.write(terminalKeyBytes(stroke.key, stroke.mods, stroke.text));
  } else {
    view.sendKey(
      code,
      stroke.mods.reduce((bits, m) => bits | BITS[m], 0),
    );
  }
}

const DOM_KEYCODES: {[key: string]: number} = {
  Tab: 9,
  Enter: 13,
  Escape: 27,
  PageUp: 33,
  PageDown: 34,
  End: 35,
  Home: 36,
  ArrowLeft: 37,
  ArrowUp: 38,
  ArrowRight: 39,
  ArrowDown: 40,
  Insert: 45,
  Delete: 46,
  ...Object.fromEntries(Array.from({length: 12}, (_, i) => [`F${i + 1}`, 112 + i])),
};

/** JS for a webview page: text is inserted at its caret, keys and chords are key events. */
export function webviewKeyJs({key, mods, text}: Stroke): string {
  const ctrl = mods.includes('ctrl');
  const alt = mods.includes('alt');
  const shift = mods.includes('shift');
  if ((text || key.length === 1) && !ctrl && !alt) {
    return `document.execCommand('insertText',false,${JSON.stringify(shift ? key.toUpperCase() : key)});true;`;
  }
  const code = /^[a-z0-9]$/i.test(key) ? key.toUpperCase().charCodeAt(0) : DOM_KEYCODES[key] ?? 0;
  const init = {key, keyCode: code, which: code, ctrlKey: ctrl, altKey: alt, shiftKey: shift, bubbles: true, cancelable: true};
  return `(function(){var t=document.activeElement||document.body,o=${JSON.stringify(init)};t.dispatchEvent(new KeyboardEvent('keydown',o));t.dispatchEvent(new KeyboardEvent('keyup',o));})();true;`;
}
