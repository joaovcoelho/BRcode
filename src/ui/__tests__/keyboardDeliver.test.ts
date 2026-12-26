/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

const mockExecute = jest.fn();
jest.mock('../../host/commands', () => ({executeCommand: mockExecute}));

import {clearFocus, getKeyboardState, setFocus, tapModifier, type Stroke} from '../keyboard/controller';
import {deliver, sendNativeKey, terminalKeyBytes, webviewKeyJs} from '../keyboard/deliver';
import type {Key} from '../keyboard/keys';
import {DEFAULT_LAYOUT, MORE_GROUPS} from '../keyboard/layout';

const all = [...DEFAULT_LAYOUT.row, ...DEFAULT_LAYOUT.pages.flat(), ...MORE_GROUPS.flatMap(g => g.keys)];
const byId = (id: string): Key => all.find(k => k.id === id)!;
const view = {sendKey: jest.fn(), write: jest.fn()};
const native = (stroke: Stroke) => sendNativeKey(stroke, view);

beforeEach(() => jest.clearAllMocks());
afterEach(() => clearFocus(getKeyboardState().surface));

test('native terminal: Up is KEYCODE_DPAD_UP without mods; armed Ctrl then c carries the Ctrl bit', () => {
  setFocus('terminal', undefined, native);
  deliver(byId('up'));
  expect(view.sendKey).toHaveBeenLastCalledWith(19, 0);
  tapModifier('ctrl');
  deliver({id: 'c', label: 'c', kind: 'text', value: 'c'});
  expect(view.sendKey).toHaveBeenLastCalledWith(31, 1);
  expect(getKeyboardState().modifiers.ctrl).toBe('off');
  deliver(byId('ctrl-d'));
  expect(view.sendKey).toHaveBeenLastCalledWith(32, 1);
  deliver(byId('f5'));
  expect(view.sendKey).toHaveBeenLastCalledWith(135, 0);
  expect(view.write).not.toHaveBeenCalled();
  deliver(byId('openBrace'));
  expect(view.write).toHaveBeenLastCalledWith('{');
});

test('a text or snippet key named like a special key is typed, not sent as that key', () => {
  for (const value of ['Insert', 'Delete', 'End', 'Home', 'Tab', 'Enter']) {
    native({key: value, mods: [], text: true});
    expect(view.write).toHaveBeenLastCalledWith(value);
  }
  native({key: 'Tab', mods: ['shift'], text: true});
  expect(view.write).toHaveBeenLastCalledWith('Tab');
  expect(view.sendKey).not.toHaveBeenCalled();
});

test('line-mode terminal: Up is ESC [ A', () => {
  expect(terminalKeyBytes('ArrowUp')).toBe('\x1b[A');
});

test('editor: armed Ctrl then s is the key s with ctrl; a chord is split', () => {
  const editor = jest.fn();
  setFocus('editor', undefined, editor);
  tapModifier('ctrl');
  deliver({id: 's', label: 's', kind: 'text', value: 's'});
  expect(editor).toHaveBeenLastCalledWith({key: 's', mods: ['ctrl'], text: true});
  deliver(byId('ctrl-z'));
  expect(editor).toHaveBeenLastCalledWith({key: 'z', mods: ['ctrl']});
});

test('webview: text is inserted, Esc is a keydown', () => {
  expect(webviewKeyJs({key: '{', mods: [], text: true})).toBe(`document.execCommand('insertText',false,"{");true;`);
  const events: {type: string; key: string; keyCode: number}[] = [];
  require('vm').runInNewContext(webviewKeyJs({key: 'Escape', mods: []}), {
    document: {activeElement: {dispatchEvent: (e: (typeof events)[number]) => events.push(e)}},
    KeyboardEvent: function (type: string, init: object) {
      return {type, ...init};
    },
  });
  expect(events[0]).toMatchObject({type: 'keydown', key: 'Escape', keyCode: 27});
});

test('command keys run the command, and nothing is sent without a surface', () => {
  deliver(byId('save'));
  expect(mockExecute).toHaveBeenCalledWith('workbench.action.files.save');
  deliver(byId('escape'));
  expect(view.sendKey).not.toHaveBeenCalled();
});

test('editor page: a chord and a key without a command become a keydown on the textarea', () => {
  const {applyKey} = require('../../../scripts/copy-monaco');
  const trigger = jest.fn();
  const target = {dispatchEvent: jest.fn()};
  (globalThis as {KeyboardEvent?: unknown}).KeyboardEvent = function (type: string, init: object) {
    return {type, ...init};
  };
  expect(applyKey({trigger}, 's', ['ctrl'], target, true)).toBe(true);
  expect(target.dispatchEvent).toHaveBeenLastCalledWith(expect.objectContaining({type: 'keydown', keyCode: 83, ctrlKey: true}));
  expect(applyKey({trigger}, 'F5', undefined, target)).toBe(true);
  expect(target.dispatchEvent).toHaveBeenLastCalledWith(expect.objectContaining({keyCode: 116}));
  expect(trigger).not.toHaveBeenCalled();
  delete (globalThis as {KeyboardEvent?: unknown}).KeyboardEvent;
});
