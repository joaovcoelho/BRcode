/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';

const injected: string[] = [];
let webProps: {
  onMessage: (e: {nativeEvent: {data: string}}) => void;
  onLayout?: (e?: {currentTarget?: {measureInWindow?: (cb: (x: number, y: number) => void) => void}}) => void;
} | null = null;

jest.mock('react-native-webview', () => {
  const ReactMock = require('react');
  return {
    WebView: ReactMock.forwardRef((props: typeof webProps, ref: React.Ref<unknown>) => {
      webProps = props;
      ReactMock.useImperativeHandle(ref, () => ({injectJavaScript: (s: string) => injected.push(s)}));
      return null;
    }),
  };
});

const mockKeyboard: Record<string, () => void> = {};
jest.mock('react-native/Libraries/Components/Keyboard/Keyboard', () => ({
  __esModule: true,
  default: {
    addListener: (event: string, listener: () => void) => {
      mockKeyboard[event] = listener;
      return {remove: () => {}};
    },
  },
}));
const mockNative = {showKeyboard: jest.fn(), clipboard: jest.fn(), haptic: jest.fn()};
jest.mock('../../../specs/NativeBRCoreApp', () => ({__esModule: true, default: mockNative}));

let mockTheme: string | undefined;
jest.mock('../../host/configuration', () => ({
  ...jest.requireActual('../../host/configuration'),
  getConfiguration: (key: string) => {
    if (key === 'window.autoDetectColorScheme') {
      return false;
    }
    return key === 'workbench.colorTheme' ? mockTheme : undefined;
  },
}));

import * as controller from '../keyboard/controller';
import {getKeyboardState, show} from '../keyboard/controller';
import {MonacoEditor, type MonacoHandle} from '../MonacoEditor';
import {editorTheme} from '../../host/themes';
import {refreshChrome} from '../shell/useChrome';

test('a load sent to a freshly mounted editor (after the welcome state) arrives once the page is ready', async () => {
  const ref = React.createRef<MonacoHandle>();
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<MonacoEditor ref={ref} />);
  });
  ref.current?.load('const a = 1;\n', 'typescript', {uri: 'content://a.ts', dirty: false});
  expect(injected).toHaveLength(0);
  await ReactTestRenderer.act(() => {
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'ready'})}});
  });
  expect(injected).toHaveLength(2);
  expect(injected[0]).toContain(JSON.stringify(JSON.stringify({type: 'theme', theme: editorTheme('Dark 2026')})));
  expect(injected[1]).toContain('const a = 1;');
  expect(injected[1]).toContain('content://a.ts');
});

test('the page gets the resolved theme on mount and whenever it changes', async () => {
  const themeMessages = () => injected.filter(s => s.includes('theme'));
  mockTheme = 'Light 2026';
  ReactTestRenderer.act(() => refreshChrome());
  injected.length = 0;
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<MonacoEditor />);
  });
  await ReactTestRenderer.act(() => {
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'ready'})}});
  });
  expect(themeMessages().at(-1)).toContain(JSON.stringify(JSON.stringify({type: 'theme', theme: editorTheme('Light 2026')})));
  mockTheme = 'Dark 2026';
  await ReactTestRenderer.act(() => refreshChrome());
  expect(themeMessages().at(-1)).toContain(JSON.stringify(JSON.stringify({type: 'theme', theme: editorTheme('Dark 2026')})));
  mockTheme = undefined;
  ReactTestRenderer.act(() => refreshChrome());
});

test("the page's address carries the theme it starts with, and a new theme does not load the page again", async () => {
  const address = () => (webProps as unknown as {source: {uri: string}}).source.uri;
  mockTheme = 'Light 2026';
  ReactTestRenderer.act(() => refreshChrome());
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<MonacoEditor />);
  });
  expect(address()).toBe('file:///android_asset/monaco/index.html#vs,ffffff');
  mockTheme = 'Dark 2026';
  await ReactTestRenderer.act(() => refreshChrome());
  expect(address()).toBe('file:///android_asset/monaco/index.html#vs,ffffff');
  mockTheme = undefined;
  ReactTestRenderer.act(() => refreshChrome());
});

test('each WebView resize (keyboard inset, panel clamp) asks the page to reveal the caret (KTD14)', async () => {
  injected.length = 0;
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<MonacoEditor />);
  });
  await ReactTestRenderer.act(() => {
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'ready'})}});
  });
  webProps?.onLayout?.();
  expect(injected.some(s => s.includes('revealCaret'))).toBe(true);
});

test('key() sends the additive C-EDITOR key message (U7)', async () => {
  injected.length = 0;
  const ref = React.createRef<MonacoHandle>();
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<MonacoEditor ref={ref} />);
  });
  await ReactTestRenderer.act(() => {
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'ready'})}});
  });
  ref.current?.key('ArrowLeft');
  expect(injected.at(-1)).toContain(JSON.stringify(JSON.stringify({type: 'key', key: 'ArrowLeft'})));
});

test('a page feature request is answered with the host result, and provider changes reach the page', async () => {
  injected.length = 0;
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<MonacoEditor />);
  });
  await ReactTestRenderer.act(() => {
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'ready'})}});
  });
  injected.length = 0;
  const {setProviders} = require('../../host/languageFeatures') as typeof import('../../host/languageFeatures');
  const items = [{handle: 1, kind: 'rename' as const, languages: ['*']}];
  await ReactTestRenderer.act(() => {
    setProviders(items);
  });
  expect(injected.at(-1)).toContain(JSON.stringify(JSON.stringify({type: 'providers', items})));
  await ReactTestRenderer.act(async () => {
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'feature', requestId: 9, name: 'provideRenameEdits', args: {handle: 1}})}});
  });
  expect(injected.at(-1)).toContain(JSON.stringify(JSON.stringify({type: 'featureResult', requestId: 9, result: null})));
});

test('decoration changes reach the page, and a page that becomes ready gets the current set', async () => {
  injected.length = 0;
  const {setDecorations} = require('../../host/languageFeatures') as typeof import('../../host/languageFeatures');
  const items = [{key: 'k', options: {}, ranges: [{range: {startLine: 1, startColumn: 1, endLine: 1, endColumn: 2}}]}];
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<MonacoEditor />);
  });
  await ReactTestRenderer.act(() => {
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'ready'})}});
  });
  await ReactTestRenderer.act(() => {
    setDecorations(items);
  });
  expect(injected.at(-1)).toContain(JSON.stringify(JSON.stringify({type: 'decorations', items})));
  injected.length = 0;
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<MonacoEditor />);
  });
  await ReactTestRenderer.act(() => {
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'ready'})}});
  });
  expect(injected.at(-1)).toContain(JSON.stringify(JSON.stringify({type: 'decorations', items})));
  await ReactTestRenderer.act(() => {
    setDecorations([]);
  });
});

test('editor text focus changes from the page reach onFocusChange', async () => {
  const onFocusChange = jest.fn();
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<MonacoEditor onFocusChange={onFocusChange} />);
  });
  await ReactTestRenderer.act(() => {
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'focus', focused: true})}});
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'focus', focused: false})}});
  });
  expect(onFocusChange.mock.calls).toEqual([[true], [false]]);
});

const ready = () =>
  ReactTestRenderer.act(() => {
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'ready'})}});
  });

test('hiding the keyboard keeps the editor surface; show() posts allowed and waits for the page to show it', async () => {
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<MonacoEditor />);
  });
  await ready();
  await ReactTestRenderer.act(() => {
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'focus', focused: true})}});
  });
  const sent = (allowed: boolean) => JSON.stringify(JSON.stringify({type: 'keyboard', allowed}));
  injected.length = 0;
  await ReactTestRenderer.act(() => mockKeyboard.keyboardDidHide());
  expect(injected.at(-1)).toContain(sent(false));
  expect(getKeyboardState().surface).toBe('editor');
  show();
  expect(injected.at(-1)).toContain(sent(true));
  expect(mockNative.showKeyboard).not.toHaveBeenCalled();
  await ReactTestRenderer.act(() => {
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'keyboardAllowed'})}});
  });
  expect(mockNative.showKeyboard).toHaveBeenCalledTimes(1);
});

test('onReady fires once per ready transition, not on every re-render (#26)', async () => {
  const calls: number[] = [];
  let root: ReactTestRenderer.ReactTestRenderer | undefined;
  await ReactTestRenderer.act(() => {
    root = ReactTestRenderer.create(<MonacoEditor onReady={() => calls.push(1)} />);
  });
  await ready();
  for (let i = 0; i < 3; i++) {
    await ReactTestRenderer.act(() => {
      root?.update(<MonacoEditor onReady={() => calls.push(1)} />);
    });
  }
  expect(calls).toHaveLength(1);
});

test('the save reply carries uri + versionId to onText and saved() echoes them (#1)', async () => {
  const onText = jest.fn();
  const ref = React.createRef<MonacoHandle>();
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<MonacoEditor ref={ref} onText={onText} />);
  });
  await ready();
  webProps?.onMessage({
    nativeEvent: {data: JSON.stringify({type: 'text', text: 'x', uri: 'content://a', versionId: 9})},
  });
  expect(onText).toHaveBeenCalledWith('x', {uri: 'content://a', versionId: 9});
  ref.current?.saved(onText.mock.calls[0][1]);
  expect(injected.at(-1)).toContain(
    JSON.stringify(JSON.stringify({type: 'saveResult', ok: true, uri: 'content://a', versionId: 9})),
  );
});

test('bufferUri() tells the page the buffer was renamed so streaming continues (#25)', async () => {
  const ref = React.createRef<MonacoHandle>();
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<MonacoEditor ref={ref} />);
  });
  await ready();
  ref.current?.bufferUri('content://b.ts');
  expect(injected.at(-1)).toContain(JSON.stringify(JSON.stringify({type: 'bufferUri', uri: 'content://b.ts'})));
});

test('codeActions() asks the page and resolves with the items of the matching reply', async () => {
  injected.length = 0;
  const ref = React.createRef<MonacoHandle>();
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<MonacoEditor ref={ref} />);
  });
  await ready();
  const asked = ref.current?.codeActions('refactor');
  expect(injected.at(-1)).toContain(JSON.stringify(JSON.stringify({type: 'codeActions', only: 'refactor', requestId: 1})));
  const item = {title: 'Extract', handle: 1, cacheId: 2, index: 0};
  await ReactTestRenderer.act(() => {
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'codeActions', requestId: 1, items: [item]})}});
  });
  await expect(asked).resolves.toEqual([item]);
});

describe('split groups', () => {
  const sent = (msg: object) => JSON.stringify(JSON.stringify(msg));
  const fromPage = (msg: object) =>
    ReactTestRenderer.act(() => {
      webProps?.onMessage({nativeEvent: {data: JSON.stringify(msg)}});
    });
  const mount = async (props: Partial<React.ComponentProps<typeof MonacoEditor>> = {}) => {
    injected.length = 0;
    const ref = React.createRef<MonacoHandle>();
    await ReactTestRenderer.act(() => {
      ReactTestRenderer.create(<MonacoEditor ref={ref} {...props} />);
    });
    await ready();
    return ref;
  };

  test('group 0 sends no group field; a load into group 1 names it and focuses it', async () => {
    const ref = await mount();
    ref.current?.find();
    expect(injected.at(-1)).toContain(sent({type: 'find'}));
    ref.current?.load('x', 'plaintext', {uri: 'content://a', dirty: false}, 1);
    expect(injected.at(-1)).toContain(sent({type: 'load', text: 'x', language: 'plaintext', uri: 'content://a', dirty: false, group: 1}));
    ref.current?.find();
    expect(injected.at(-1)).toContain(sent({type: 'find', group: 1}));
  });

  test('save, edits and selection can name a group other than the focused one', async () => {
    const ref = await mount();
    const range = {startLine: 1, startColumn: 1, endLine: 1, endColumn: 2};
    ref.current?.requestSave(1);
    expect(injected.at(-1)).toContain(sent({type: 'saveRequest', group: 1}));
    ref.current?.applyEdits([{range, text: 'x'}], 1);
    expect(injected.at(-1)).toContain(sent({type: 'applyEdits', edits: [{range, text: 'x'}], group: 1}));
    ref.current?.setSelection(range, true, 1);
    expect(injected.at(-1)).toContain(sent({type: 'setSelection', range, reveal: true, group: 1}));
    ref.current?.requestSave(0);
    expect(injected.at(-1)).toContain(sent({type: 'saveRequest'}));
  });

  test('a background load names its group and leaves the focus where it was', async () => {
    const ref = await mount();
    ref.current?.load('x', 'plaintext', {uri: 'content://a', dirty: false}, 1, false);
    expect(injected.at(-1)).toContain(sent({type: 'load', text: 'x', language: 'plaintext', uri: 'content://a', dirty: false, focus: false, group: 1}));
    ref.current?.find();
    expect(injected.at(-1)).toContain(sent({type: 'find'}));
  });

  test('focusGroup from the page moves the default group and reaches onFocusGroup', async () => {
    const onFocusGroup = jest.fn();
    const ref = await mount({onFocusGroup});
    await fromPage({type: 'focusGroup', group: 1});
    expect(onFocusGroup).toHaveBeenCalledWith(1);
    ref.current?.goto(4);
    expect(injected.at(-1)).toContain(sent({type: 'goto', line: 4, group: 1}));
    await fromPage({type: 'focusGroup', group: 0});
    ref.current?.goto(5);
    expect(injected.at(-1)).toContain(sent({type: 'goto', line: 5}));
  });

  test('page events reach the callbacks with their group', async () => {
    const onDirty = jest.fn();
    const onCursor = jest.fn();
    const onText = jest.fn();
    await mount({onDirty, onCursor, onText});
    await fromPage({type: 'dirty', dirty: true, group: 1});
    await fromPage({type: 'cursor', line: 2, column: 3, group: 1});
    await fromPage({type: 'text', text: 't', uri: 'content://a', versionId: 3, group: 1});
    expect(onDirty).toHaveBeenCalledWith(true, 1);
    expect(onCursor).toHaveBeenCalledWith(2, 3, 1);
    expect(onText).toHaveBeenCalledWith('t', {uri: 'content://a', versionId: 3, group: 1});
  });

  test('saved() answers the group the save reply came from', async () => {
    const ref = await mount();
    ref.current?.saved({uri: 'content://a', versionId: 3, group: 1});
    expect(injected.at(-1)).toContain(sent({type: 'saveResult', ok: true, uri: 'content://a', versionId: 3, group: 1}));
  });

  test('split() shows and hides the second editor; settings then reach both groups', async () => {
    const ref = await mount();
    injected.length = 0;
    ref.current?.split(false);
    expect(injected).toHaveLength(0);
    ref.current?.split(true, 0.4);
    expect(injected.at(-1)).toContain(sent({type: 'split', enabled: true, fraction: 0.4}));
    ref.current?.wrap(true);
    expect(injected.slice(-2).map(s => s.includes('"group\\":1'))).toEqual([false, true]);
    ref.current?.split(false, undefined, 1);
    expect(injected.at(-1)).toContain(sent({type: 'split', enabled: false, keep: 1}));
    injected.length = 0;
    ref.current?.wrap(false);
    expect(injected).toHaveLength(1);
  });
});

test('a page tap hint is placed at the page y plus the WebView window top', async () => {
  const hint = jest.spyOn(controller, 'showTapHint').mockImplementation(() => {});
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<MonacoEditor />);
  });
  webProps?.onLayout?.({currentTarget: {measureInWindow: cb => cb(0, 100)}});
  await ReactTestRenderer.act(() => {
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'tapHint', y: 20})}});
  });
  expect(hint).toHaveBeenCalledWith('editor', 120);
  hint.mockRestore();
});

test('a page closeKeyboard message hides the keyboard', async () => {
  const hidden = jest.spyOn(controller, 'hide').mockImplementation(() => {});
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<MonacoEditor />);
  });
  await ReactTestRenderer.act(() => {
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'closeKeyboard'})}});
  });
  expect(hidden).toHaveBeenCalledTimes(1);
  hidden.mockRestore();
});

describe('selection toolbar', () => {
  const sent = (msg: object) => JSON.stringify(JSON.stringify(msg));
  const fromPage = (msg: object) =>
    ReactTestRenderer.act(() => {
      webProps?.onMessage({nativeEvent: {data: JSON.stringify(msg)}});
    });
  const open = async () => {
    mockNative.clipboard.mockReset();
    let root!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(() => {
      root = ReactTestRenderer.create(<MonacoEditor />);
    });
    await ready();
    await fromPage({type: 'selectionMenu', top: 100, bottom: 118, hasSelection: true, actions: [{id: 'editor.action.quickCommand', label: 'Command Palette'}], group: 0});
    injected.length = 0;
    const find = (label: string) => root.root.findAll(n => n.props.accessibilityLabel === label && n.props.onPress)[0];
    const press = (label: string) =>
      ReactTestRenderer.act(() => {
        find(label).props.onPress();
      });
    return {find, press};
  };

  test('Cut copies the page text, then deletes the selection', async () => {
    const bar = await open();
    await bar.press('Cut');
    expect(injected.at(-1)).toContain(sent({type: 'getSelectionText', cut: true}));
    await fromPage({type: 'selectionText', text: 'abc', cut: true, group: 0});
    expect(mockNative.clipboard).toHaveBeenCalledWith('abc');
    expect(injected.at(-1)).toContain(sent({type: 'action', id: 'deleteRight'}));
  });

  test('a clipboard that rejects the text keeps it in the file', async () => {
    await open();
    mockNative.clipboard.mockImplementation(() => {
      throw new Error('too large');
    });
    await fromPage({type: 'selectionText', text: 'abc', cut: true});
    expect(injected).toHaveLength(0);
  });

  test('Copy only copies, Paste sends the clipboard, and a hide message removes the bar', async () => {
    const bar = await open();
    await bar.press('Paste');
    expect(injected).toHaveLength(0); // empty clipboard
    mockNative.clipboard.mockReturnValue('xyz');
    await bar.press('Paste');
    expect(injected.at(-1)).toContain(sent({type: 'insertText', text: 'xyz'}));
    await bar.press('Select All');
    expect(injected.at(-1)).toContain(sent({type: 'action', id: 'editor.action.selectAll'}));
    await bar.press('Copy');
    expect(injected.at(-1)).toContain(sent({type: 'getSelectionText', cut: false}));
    expect(bar.find('Copy')).toBeUndefined();
    await fromPage({type: 'selectionText', text: 'abc', cut: false});
    expect(injected.at(-1)).toContain(sent({type: 'getSelectionText', cut: false}));
    await fromPage({type: 'selectionMenu', top: 1, bottom: 2, hasSelection: true, actions: []});
    expect(bar.find('Copy')).toBeDefined();
    await fromPage({type: 'selectionMenu', hide: true});
    expect(bar.find('Copy')).toBeUndefined();
  });
});

describe('keys typed with a modifier of the extra keys bar', () => {
  const type = async (key: string, onChord?: (chord: string) => boolean) => {
    await ReactTestRenderer.act(() => {
      ReactTestRenderer.create(<MonacoEditor onChord={onChord} />);
    });
    await ready();
    injected.length = 0;
    controller.tapModifier('ctrl');
    expect(injected.at(-1)).toContain(JSON.stringify(JSON.stringify({type: 'modifiers', held: true, locked: false})));
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'chord', key, group: 0})}});
    expect(getKeyboardState().modifiers.ctrl).toBe('off');
    return injected.join();
  };
  const sent = (msg: unknown) => JSON.stringify(JSON.stringify(msg));

  test('Ctrl+a goes to the editor', async () => {
    expect(await type('a')).toContain(sent({type: 'key', key: 'a', mods: ['ctrl']}));
  });

  test('Ctrl+s is the app command, and the editor gets no key', async () => {
    const onChord = jest.fn(() => true);
    expect(await type('s', onChord)).not.toContain('\\"type\\":\\"key\\"');
    expect(onChord).toHaveBeenCalledWith('ctrl+s');
  });

  test('Ctrl+c copies, or the line when nothing is selected', async () => {
    expect(await type('c')).toContain(sent({type: 'getSelectionText', cut: false, line: true}));
  });
});

test('focus reported by a covered group does not bring up the key bar', async () => {
  const onFocusChange = jest.fn();
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<MonacoEditor covered={[0]} onFocusChange={onFocusChange} />);
  });
  const focus = (group: number) =>
    ReactTestRenderer.act(() => webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'focus', focused: true, group})}}));
  const set = jest.spyOn(controller, 'setFocus');
  await focus(0);
  expect(set).not.toHaveBeenCalled();
  expect(onFocusChange).not.toHaveBeenCalled();
  await focus(1);
  expect(set).toHaveBeenCalledTimes(1);
  set.mockRestore();
});
