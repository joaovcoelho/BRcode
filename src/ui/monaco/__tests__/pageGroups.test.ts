/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// Runs the generated Monaco page against a stub of Monaco: only the group, model and message logic.

import vm from 'vm';

type Msg = Record<string, unknown>;
type Listener = () => void;

class FakeModel {
  value = '';
  disposed = false;
  uri = {};
  constructor(private editors: FakeEditor[]) {}
  setValue = (text: string) => {
    this.value = text;
    this.editors.filter(e => e.model === this).forEach(e => e.handlers.change?.());
  };
  getValue = () => this.value;
  getLanguageId = () => 'plaintext';
  getWordAtPosition = () => null;
  getWordUntilPosition = () => ({startColumn: 1});
  dispose = () => {
    this.disposed = true;
  };
}

class FakeEditor {
  handlers: Record<string, Listener> = {};
  constructor(
    public el: unknown,
    public model: FakeModel,
    public options: Record<string, unknown>,
    all: FakeEditor[],
  ) {
    all.push(this);
  }
  setValueOnModel(text: string) {
    this.model.setValue(text);
  }
  setModel = (m: FakeModel) => {
    this.model = m;
  };
  onDidChangeModelContent = (cb: Listener) => {
    this.handlers.change = cb;
  };
  onDidFocusEditorText = (cb: Listener) => {
    this.handlers.focus = cb;
  };
  onDidBlurEditorText = () => {};
  onDidChangeCursorPosition = () => {};
  onDidChangeCursorSelection = () => {};
  onContextMenu = () => {};
  onMouseDown = () => {};
  addCommand = () => {};
  typing: Record<string, Array<(e: Record<string, unknown>) => void>> = {};
  /** A trusted event on Monaco's text input; true when the page took it. */
  press(type: string, e: Record<string, unknown>) {
    let taken = false;
    const event = {isTrusted: true, preventDefault: () => (taken = true), stopImmediatePropagation: () => {}, ...e};
    this.typing[type]?.forEach(on => on(event));
    return taken;
  }
  input = {addEventListener: (type: string, on: (e: Record<string, unknown>) => void) => (this.typing[type] ??= []).push(on), selectionStart: 1, selectionEnd: 1, blur: () => {}, focus: () => {}};
  getDomNode = () => ({querySelector: () => this.input});
  createDecorationsCollection = () => ({set: () => {}});
  getRawOptions = () => ({fontSize: 12, wordWrap: 'on'});
  getVisibleRanges = () => [];
  getSelection = () => ({});
  getOption = () => 12;
  saveViewState = () => ({});
  restoreViewState = () => {};
  deltaDecorations = () => [];
  getAction = () => null;
  updateOptions = (o: Record<string, unknown>) => {
    Object.assign(this.options, o);
  };
  layout = () => {};
  focus = () => this.handlers.focus?.();
}

const DARK = {base: 'vs-dark', colors: {'editor.background': '#121314'}};

function startPage(hash = '#vs-dark,121314') {
  const themes: Array<[string, Record<string, unknown>]> = [];
  const variables: Record<string, string> = {};
  const {html} = require('../../../../scripts/copy-monaco') as {html: string};
  const script = html.split('<script>').slice(1).map(part => part.split('</script>')[0]).join('\n');
  const editors: FakeEditor[] = [];
  const models: FakeModel[] = [];
  const posted: Msg[] = [];
  const els: Record<string, {style: Record<string, string>}> = {};
  const noop = () => {};
  const monaco = {
    editor: {
      createModel: () => {
        const m = new FakeModel(editors);
        models.push(m);
        return m;
      },
      create: (el: unknown, opts: {model: FakeModel} & Record<string, unknown>) => {
        const {model, ...rest} = opts;
        return new FakeEditor(el, model, rest, editors);
      },
      defineTheme: (name: string, theme: Record<string, unknown>) => themes.push([name, theme]),
      setModelLanguage: noop,
      setModelMarkers: noop,
      registerCommand: noop,
      MouseTargetType: {GUTTER_GLYPH_MARGIN: 1},
      EditorOption: {fontSize: 1},
    },
    languages: {getLanguages: () => [], CompletionItemKind: {}, CompletionItemInsertTextRule: {}},
    KeyMod: {CtrlCmd: 1},
    KeyCode: {Space: 1},
    Range: class {},
    Selection: class {},
    MarkerSeverity: {},
  };
  let onMessage: ((e: {data: string}) => void) | null = null;
  let onWindowFocus = () => {};
  const doc = {
    documentElement: {style: {setProperty: (name: string, value: string) => (variables[name] = value)}},
    getElementById: (id: string) => (els[id] ??= {style: {}, addEventListener: noop} as never),
    createElement: () => ({appendChild: noop}),
    createTextNode: noop,
    head: {appendChild: noop},
    addEventListener: noop,
    hasFocus: () => true,
    hidden: false,
    activeElement: null as unknown,
  };
  const win = {
    ReactNativeWebView: {postMessage: (s: string) => posted.push(JSON.parse(s))},
    addEventListener: (type: string, cb: (e: {data: string}) => void) => {
      if (type === 'message') {
        onMessage = cb;
      }
      if (type === 'focus') {
        onWindowFocus = cb as () => void;
      }
    },
  };
  const req = Object.assign((_deps: string[], cb: () => void) => cb(), {config: noop});
  vm.runInNewContext(script, {require: req, monaco, window: win, location: {hash}, document: doc, self: {}, setTimeout, clearTimeout});
  const send = (msg: Msg) => onMessage?.({data: JSON.stringify(msg)});
  return {send, posted, editors, models, els, doc, themes, variables, windowFocus: () => onWindowFocus()};
}

const only = (posted: Msg[], type: string) => posted.filter(m => m.type === type);

describe('Monaco page groups', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('without a group the single editor loads, edits and saves as before', () => {
    const page = startPage();
    expect(page.editors).toHaveLength(1);
    page.send({type: 'load', text: 'a', uri: 'content://a', language: 'plaintext'});
    expect(page.editors[0].model.value).toBe('a');
    page.editors[0].setValueOnModel('ab');
    page.send({type: 'saveRequest'});
    const reply = only(page.posted, 'text')[0];
    expect(reply).toMatchObject({text: 'ab', uri: 'content://a', group: 0});
    page.send({type: 'saveResult', ok: true, uri: 'content://a', versionId: reply.versionId});
    expect(only(page.posted, 'dirty').pop()).toMatchObject({dirty: false, group: 0});
  });

  test('the page has the theme the host set before load, and every editor follows a change', () => {
    const page = startPage();
    expect(page.themes).toEqual([['brcode', {...DARK, inherit: true, rules: []}]]);
    expect(startPage('').themes).toEqual([['brcode', {base: 'vs-dark', colors: {}, inherit: true, rules: []}]]);
    expect(page.variables).toEqual({'--vscode-editor-background': '#121314'});
    page.send({type: 'split', enabled: true, fraction: 0.5});
    expect(page.editors.map(e => e.options.theme)).toEqual(['brcode', 'brcode']);
    const light = {base: 'vs', colors: {'editor.background': '#ffffff'}};
    page.send({type: 'theme', theme: light});
    expect(page.themes.at(-1)).toEqual(['brcode', {...light, inherit: true, rules: []}]);
    expect(page.variables['--vscode-editor-background']).toBe('#ffffff');
    // An extension theme brings its syntax colours: nothing is taken from Monaco's own.
    const rules = [{token: 'comment', foreground: '#607080'}];
    page.send({type: 'theme', theme: {...light, rules}});
    expect(page.themes.at(-1)).toEqual(['brcode', {...light, inherit: false, rules}]);
  });

  test('a letter typed while Ctrl is on in the extra keys bar is a shortcut, not text; the next one is text', () => {
    const page = startPage();
    const letter = {inputType: 'insertText', data: 'a'};
    expect(page.editors[0].press('beforeinput', letter)).toBe(false);
    page.send({type: 'modifiers', held: true, locked: false});
    expect(page.editors[0].press('beforeinput', letter)).toBe(true);
    expect(only(page.posted, 'chord')).toEqual([{type: 'chord', key: 'a', group: 0}]);
    expect(page.editors[0].press('beforeinput', letter)).toBe(false);
  });

  test('an app shortcut of a hardware keyboard goes to the app; other keys stay with Monaco', () => {
    const page = startPage();
    const chord = {key: 'P', keyCode: 80, ctrlKey: true, shiftKey: true};
    expect(page.editors[0].press('keydown', chord)).toBe(false);
    page.send({type: 'appChords', chords: ['ctrl+shift+p']});
    expect(page.editors[0].press('keydown', chord)).toBe(true);
    expect(page.editors[0].press('keydown', {key: 'z', keyCode: 90, ctrlKey: true})).toBe(false);
    expect(page.editors[0].press('keydown', {key: 'p', keyCode: 80})).toBe(false);
    expect(only(page.posted, 'chord')).toEqual([{type: 'chord', key: 'P', mods: ['ctrl', 'shift'], group: 0}]);
  });

  test('a locked modifier takes every key, Enter and Backspace too', () => {
    const page = startPage();
    page.send({type: 'modifiers', held: true, locked: true});
    page.editors[0].press('beforeinput', {inputType: 'insertText', data: 'b'});
    page.editors[0].press('beforeinput', {inputType: 'insertLineBreak', data: null});
    page.editors[0].press('keydown', {key: 'Backspace', keyCode: 8});
    page.editors[0].press('keydown', {key: 'Unidentified', keyCode: 229});
    expect(only(page.posted, 'chord').map(m => m.key)).toEqual(['b', 'Enter', 'Backspace']);
  });

  test('split shows the second editor with the divider fraction and hides it again', () => {
    const page = startPage();
    page.send({type: 'split', enabled: true, fraction: 0.4});
    expect(page.editors).toHaveLength(2);
    expect(page.els.ed.style.flex).toBe('0.4 1 0');
    expect(page.els.ed1.style.display).toBe('block');
    expect(page.editors[1].options).toMatchObject({wordWrap: 'on'});
    page.send({type: 'split', enabled: false});
    expect(page.els.ed1.style.display).toBe('none');
  });

  test('the same file in both groups is one buffer; only group 0 streams it', () => {
    const page = startPage();
    page.send({type: 'split', enabled: true, fraction: 0.5});
    page.send({type: 'load', text: 'x', uri: 'content://a', language: 'plaintext'});
    page.send({type: 'load', text: 'stale', uri: 'content://a', language: 'plaintext', group: 1});
    expect(page.editors[1].model).toBe(page.editors[0].model);
    expect(page.editors[0].model.value).toBe('x');
    page.editors[1].setValueOnModel('xy');
    expect(only(page.posted, 'dirty').filter(m => m.dirty === true).map(m => m.group).sort()).toEqual([0, 1]);
    jest.advanceTimersByTime(400);
    expect(only(page.posted, 'bufferText')).toEqual([expect.objectContaining({uri: 'content://a', text: 'xy', group: 0})]);
    page.send({type: 'saveRequest', group: 1});
    const reply = only(page.posted, 'text').pop() as Msg;
    expect(reply.group).toBe(1);
    page.send({type: 'saveResult', ok: true, uri: 'content://a', versionId: reply.versionId, group: 1});
    const lastDirty = [0, 1].map(group => only(page.posted, 'dirty').filter(m => m.group === group).pop()?.dirty);
    expect(lastDirty).toEqual([false, false]);
  });

  test('loading another file into a group leaves the shared buffer to the other group', () => {
    const page = startPage();
    page.send({type: 'split', enabled: true});
    page.send({type: 'load', text: 'x', uri: 'content://a'});
    page.send({type: 'load', text: 'x', uri: 'content://a', group: 1});
    page.send({type: 'load', text: 'b', uri: 'content://b', group: 1});
    expect(page.editors[0].model.value).toBe('x');
    expect(page.editors[1].model.value).toBe('b');
    expect(page.editors[1].model).not.toBe(page.editors[0].model);
    expect(only(page.posted, 'focusGroup').pop()).toEqual({type: 'focusGroup', group: 1});
  });

  test('a background load fills its group without taking focus', () => {
    const page = startPage();
    page.send({type: 'split', enabled: true});
    page.send({type: 'load', text: 'b', uri: 'content://b', group: 1, focus: false});
    expect(page.editors[1].model.value).toBe('b');
    expect(only(page.posted, 'focusGroup')).toEqual([]);
  });

  test('editor focus is reported only while the page has the Android focus', () => {
    const page = startPage();
    page.doc.hasFocus = () => false;
    page.editors[0].focus();
    expect(only(page.posted, 'focus')).toEqual([]);
    page.doc.hasFocus = () => true;
    page.windowFocus(); // the DOM focus is elsewhere
    expect(only(page.posted, 'focus')).toEqual([]);
    page.doc.activeElement = page.editors[0].input;
    page.windowFocus();
    expect(only(page.posted, 'focus')).toEqual([{type: 'focus', focused: true, group: 0}]);
  });

  test('the refocus that opens the keyboard is not reported', () => {
    const page = startPage();
    const editor = page.editors[0];
    editor.input.focus = () => editor.focus();
    page.doc.activeElement = editor.input;
    page.send({type: 'keyboard', allowed: true});
    expect(only(page.posted, 'focus')).toEqual([]);
    expect(only(page.posted, 'keyboardAllowed')).toHaveLength(1);
  });

  test('closing group 0 keeps group 1 buffer in group 0', () => {
    const page = startPage();
    page.send({type: 'split', enabled: true});
    page.send({type: 'load', text: 'a', uri: 'content://a'});
    page.send({type: 'load', text: 'b', uri: 'content://b', group: 1});
    page.editors[1].setValueOnModel('b2');
    page.send({type: 'split', enabled: false, keep: 1});
    expect(page.editors[0].model.value).toBe('b2');
    page.send({type: 'saveRequest'});
    expect(only(page.posted, 'text').pop()).toMatchObject({uri: 'content://b', text: 'b2'});
    page.send({type: 'split', enabled: true});
    page.send({type: 'saveRequest', group: 1});
    expect(only(page.posted, 'text').pop()).toMatchObject({uri: null, text: '', group: 1});
  });
});
