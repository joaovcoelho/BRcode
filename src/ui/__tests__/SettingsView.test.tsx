/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

const mockValues: {[key: string]: unknown} = {};
const mockStorage: {[key: string]: unknown} = {};
const mockListeners = new Set<() => void>();
const mockUpdate = jest.fn((key: string, value: unknown, _scope: string) => {
  if (value === undefined) {
    delete mockValues[key];
  } else {
    mockValues[key] = value;
  }
  mockListeners.forEach(listener => listener());
  return Promise.resolve();
});
jest.mock('../../host/configuration', () => ({
  getConfiguration: (key: string, scope?: string) => (scope === 'default' ? null : mockValues[key] ?? null),
  updateConfiguration: (key: string, value: unknown, scope: string) => mockUpdate(key, value, scope),
  onConfigurationChange: (listener: () => void) => {
    mockListeners.add(listener);
    return () => mockListeners.delete(listener);
  },
  storageGet: (key: string) => mockStorage[key] ?? null,
  storageSet: (key: string, value: unknown) => {
    mockStorage[key] = value;
    return Promise.resolve();
  },
}));
const mockInvoke = jest.fn((_name: string, _args?: unknown): Promise<unknown> => Promise.resolve(undefined));
jest.mock('../../host/extHost', () => ({invokeMainThread: (name: string, args?: unknown) => mockInvoke(name, args)}));
jest.mock('../../host/workspace', () => ({getWorkspaceIdentity: () => null}));
const mockCopy = jest.fn();
jest.mock('../../host/clipboard', () => ({clipboardWrite: (text: string) => mockCopy(text)}));
jest.mock('../../host/app', () => ({openExternal: jest.fn(() => Promise.resolve()), haptic: jest.fn()}));

import {Dimensions, Keyboard, StyleSheet, Text, TextInput, View} from 'react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import ReactTestRenderer from 'react-test-renderer';
import {cachedSettingsModel, type SettingsModel} from '../../host/settingsModel';
import {Pressable} from '../Pressable';
import {filterSettings, settingLine} from '../settings/filter';
import {refreshChrome} from '../shell/useChrome';
import {SettingsView} from '../SettingsView';

const METRICS = {frame: {x: 0, y: 0, width: 400, height: 800}, insets: {top: 0, left: 0, right: 0, bottom: 0}};
const act = ReactTestRenderer.act;
const nativeMethods = jest.requireActual('@react-native/jest-preset/jest/MockNativeMethods').default;

const handlers = {
  onClose: jest.fn(),
  onOpenLicenses: jest.fn(),
  onCheckUpdates: jest.fn(),
  onEditSettingsJson: jest.fn(),
  onCommand: jest.fn(),
};

const MODEL: SettingsModel = {
  toc: [
    {id: 'brcode', label: 'BRcode', settings: ['brcode.keyboard.openOn', 'brcode.extraKeys.layout'], children: []},
    {
      id: 'extensions',
      label: 'Extensions',
      settings: [],
      children: [{id: 'extensions/pub.ext', label: 'My Ext', settings: ['myExt.count', 'myExt.old'], children: []}],
    },
  ],
  settings: [
    {
      key: 'brcode.keyboard.openOn',
      title: 'Brcode › Keyboard: Open On',
      type: 'string',
      enum: ['doubleTap', 'singleTap'],
      enumItemLabels: ['Double tap', 'Single tap'],
      default: 'doubleTap',
      description: 'The gesture that opens a hidden keyboard.',
    },
    {key: 'brcode.extraKeys.layout', title: 'Brcode › Extra Keys: Layout', type: ['object', 'null'], default: null},
    {
      key: 'myExt.count',
      title: 'My Ext: Count',
      type: 'integer',
      minimum: 1,
      maximum: 9,
      default: 2,
      markdownDescription: 'How many. See `#myExt.old#` or [run](command:myExt.run).',
      extensionId: 'pub.ext',
    },
    {key: 'myExt.old', title: 'My Ext: Old', type: 'boolean', default: false, deprecationMessage: 'Gone.', extensionId: 'pub.ext'},
  ],
};

const page = (props: {visible?: boolean; initialQuery?: string} = {}) => (
  <SafeAreaProvider initialMetrics={METRICS}>
    <SettingsView visible {...handlers} {...props} />
  </SafeAreaProvider>
);

async function render(initialQuery?: string) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = ReactTestRenderer.create(page({initialQuery}));
  });
  mounted.push(tree);
  return tree;
}

const mounted: ReactTestRenderer.ReactTestRenderer[] = [];
// The list batches its cells on timers: run them inside act, then unmount.
afterEach(() => {
  act(() => {
    jest.runOnlyPendingTimers();
  });
  mounted.splice(0).forEach(tree => act(() => tree.unmount()));
});

type Tree = ReactTestRenderer.ReactTestRenderer;

const byLabel = (tree: Tree, label: string) =>
  tree.root.findAll(n => n.type !== Pressable && n.props.accessibilityLabel === label && typeof n.props.onPress === 'function');
const press = (tree: Tree, label: string) => act(async () => byLabel(tree, label)[0].props.onPress());
const input = (tree: Tree, label: string) => tree.root.findAllByType(TextInput).find(i => i.props.accessibilityLabel === label)!;
const search = (tree: Tree, text: string) => act(async () => input(tree, 'Search settings').props.onChangeText(text));
const submit = (tree: Tree, label: string, text: string) => act(async () => input(tree, label).props.onEndEditing({nativeEvent: {text}}));
const texts = (tree: Tree) => tree.root.findAllByType(Text).map(t => [t.props.children].flat().join(''));
const toggle = (tree: Tree) => tree.root.find(n => n.type === Pressable && n.props.accessibilityRole === 'switch');
const keys = (query: string) => filterSettings(cachedSettingsModel(), query).map(def => def.key);

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockInvoke.mockImplementation(() => Promise.resolve(undefined));
  mockListeners.clear();
  Object.keys(mockValues).forEach(key => delete mockValues[key]);
  Object.keys(mockStorage).forEach(key => delete mockStorage[key]);
  nativeMethods.measureInWindow.mockImplementation((done: (...box: number[]) => void) => done(12, 100, 376, 48));
  refreshChrome();
});

const withHost = () => mockInvoke.mockImplementation(name => Promise.resolve(name === 'settingsModel' ? JSON.parse(JSON.stringify(MODEL)) : null));

test('without the extension host every setting of the old page is there with its control', async () => {
  const tree = await render();
  const switches = ['editor.minimap.enabled', 'window.autoDetectColorScheme'];
  const dropdowns = [
    'editor.wordWrap',
    'editor.lineNumbers',
    'workbench.colorTheme',
    'files.autoSave',
    'brcode.keyboard.openOn',
    'brcode.openLinks',
  ];
  const inputs = [
    'editor.fontSize',
    'editor.fontFamily',
    'editor.tabSize',
    'window.zoomLevel',
    'terminal.integrated.fontSize',
    'brcode.extraKeys.background',
    'brcode.extraKeys.foreground',
  ];
  for (const key of [...switches, ...dropdowns, ...inputs]) {
    await search(tree, `@id:${key}`);
    expect(byLabel(tree, `More actions for ${key}`)).toHaveLength(1);
    if (switches.includes(key)) {
      expect(toggle(tree).props.accessibilityLabel).toBe(key);
    } else if (dropdowns.includes(key)) {
      expect(tree.root.findAll(n => typeof n.type !== 'string' && n.props.accessibilityLabel?.startsWith(`${key}: `))).not.toHaveLength(0);
    } else {
      expect(input(tree, key)).toBeDefined();
    }
  }
});

test('search takes text, @id, @ext, @modified and a bare setting key', async () => {
  withHost();
  await render();
  expect(keys('how many')).toEqual(['myExt.count']);
  expect(keys('open keyboard')).toEqual(['brcode.keyboard.openOn']);
  expect(keys('@id:brcode.keyboard.openOn')).toEqual(['brcode.keyboard.openOn']);
  expect(keys('brcode.keyboard.openOn')).toEqual(['brcode.keyboard.openOn']);
  expect(keys('@ext:pub.ext')).toEqual(['myExt.count']);
  expect(keys('@modified')).toEqual([]);
  mockValues['myExt.count'] = 3;
  mockValues['myExt.old'] = false;
  expect(keys('@modified')).toEqual(['myExt.count']);
  expect(keys('@ext:pub.ext')).toEqual(['myExt.count', 'myExt.old']);
});

test('the tap-hint query lands on exactly the keyboard row, and a plain reopen shows every setting', async () => {
  const tree = await render('brcode.keyboard.openOn');
  expect(input(tree, 'Search settings').props.value).toBe('brcode.keyboard.openOn');
  expect(tree.root.findAll(n => n.type === Pressable && /^More actions for /.test(n.props.accessibilityLabel))).toHaveLength(1);
  expect(texts(tree)).toContain('1 Setting Found');
  await act(async () => tree.update(page({visible: false, initialQuery: 'brcode.keyboard.openOn'})));
  await act(async () => tree.update(page({initialQuery: ''})));
  expect(input(tree, 'Search settings').props.value).toBe('');
});

test('the dropdown writes the chosen value and shows the modified marker; Reset Setting removes it', async () => {
  withHost();
  const tree = await render('brcode.keyboard.openOn');
  expect(texts(tree)).not.toContain('Modified');
  await press(tree, 'brcode.keyboard.openOn: Double tap');
  await press(tree, 'Single tap');
  expect(mockUpdate).toHaveBeenLastCalledWith('brcode.keyboard.openOn', 'singleTap', 'user');
  expect(mockInvoke).not.toHaveBeenCalledWith('updateSetting', expect.anything());
  expect(texts(tree)).toContain('Modified');
  await press(tree, 'More actions for brcode.keyboard.openOn');
  await press(tree, 'Copy Setting as JSON');
  expect(mockCopy).toHaveBeenLastCalledWith('"brcode.keyboard.openOn": "singleTap"');
  await press(tree, 'More actions for brcode.keyboard.openOn');
  await press(tree, 'Copy Setting ID');
  expect(mockCopy).toHaveBeenLastCalledWith('brcode.keyboard.openOn');
  await press(tree, 'More actions for brcode.keyboard.openOn');
  await press(tree, 'Reset Setting');
  expect(mockUpdate).toHaveBeenLastCalledWith('brcode.keyboard.openOn', undefined, 'user');
  expect(texts(tree)).not.toContain('Modified');
});

test('a number is validated, and an extension setting write reaches the extension host and the cache', async () => {
  withHost();
  const tree = await render('myExt.count');
  for (const [text, error] of [
    ['a', 'Value must be a number.'],
    ['1.5', 'Value must be an integer.'],
    ['10', 'Value must be less than or equal to 9.'],
    ['0', 'Value must be greater than or equal to 1.'],
  ]) {
    await submit(tree, 'myExt.count', text);
    expect(texts(tree)).toContain(error);
  }
  expect(mockUpdate).not.toHaveBeenCalled();
  await submit(tree, 'myExt.count', '5');
  expect(mockUpdate).toHaveBeenLastCalledWith('myExt.count', 5, 'user');
  expect(mockInvoke).toHaveBeenLastCalledWith('updateSetting', {key: 'myExt.count', value: 5});
  expect((mockStorage['settings.model'] as SettingsModel).settings.find(s => s.key === 'myExt.count')!.userValue).toBe(5);
  await submit(tree, 'myExt.count', '');
  expect(mockInvoke).toHaveBeenLastCalledWith('updateSetting', {key: 'myExt.count', value: undefined});
});

test('a colour that is not #rrggbb is refused', async () => {
  const tree = await render('brcode.extraKeys.background');
  await submit(tree, 'brcode.extraKeys.background', 'green');
  expect(texts(tree)).toContain('Use a colour as #rrggbb.');
  await submit(tree, 'brcode.extraKeys.background', '#00ff00');
  expect(mockUpdate).toHaveBeenLastCalledWith('brcode.extraKeys.background', '#00ff00', 'user');
});

test('a switch writes its boolean', async () => {
  const tree = await render('window.autoDetectColorScheme');
  await act(async () => toggle(tree).props.onPress());
  expect(mockUpdate).toHaveBeenLastCalledWith('window.autoDetectColorScheme', true, 'user');
});

test('an object setting opens settings.json at its key; the header button opens the file', async () => {
  withHost();
  const tree = await render('brcode.extraKeys.layout');
  await press(tree, 'Edit brcode.extraKeys.layout in settings.json');
  expect(handlers.onEditSettingsJson).toHaveBeenLastCalledWith('brcode.extraKeys.layout');
  await press(tree, 'Edit in settings.json');
  expect(handlers.onEditSettingsJson).toHaveBeenLastCalledWith();
});

test('description links show a setting or run a command', async () => {
  withHost();
  const tree = await render('myExt.count');
  const link = (label: string) => tree.root.findAll(n => n.props.accessibilityRole === 'link' && n.props.accessibilityLabel === label)[0];
  await act(async () => link('run').props.onPress());
  expect(handlers.onCommand).toHaveBeenCalledWith('myExt.run', undefined);
  await act(async () => link('Show setting myExt.old').props.onPress());
  expect(input(tree, 'Search settings').props.value).toBe('@id:myExt.old');
});

test('a description link is coloured while pressed and opens on the lift only (press US3-AC2)', async () => {
  withHost();
  const tree = await render('myExt.count');
  const link = () => tree.root.findAll(n => n.props.accessibilityRole === 'link' && n.props.accessibilityLabel === 'run')[0];
  const colour = () => StyleSheet.flatten(link().props.style).backgroundColor;
  handlers.onCommand.mockClear();
  await act(async () => link().props.onPressIn());
  expect(colour()).toBeTruthy();
  expect(handlers.onCommand).not.toHaveBeenCalled();
  await act(async () => link().props.onPressOut());
  expect(colour()).toBeUndefined();
});

test('the model lists an extension under Extensions with a table of contents entry', async () => {
  withHost();
  const tree = await render();
  expect(texts(tree)).toEqual(expect.arrayContaining(['Extensions', 'My Ext', 'Open keyboard with']));
  await press(tree, 'Table of contents');
  expect(byLabel(tree, 'Go to My Ext settings')).toHaveLength(1);
  await press(tree, 'Go to My Ext settings');
});

test('the About entries and the back control call their handlers', async () => {
  withHost();
  const tree = await render();
  await press(tree, 'Close settings');
  await press(tree, 'Open-source licenses');
  await press(tree, 'Check for updates');
  expect(handlers.onOpenLicenses).toHaveBeenCalled();
  expect(handlers.onCheckUpdates).toHaveBeenCalled();
  expect(handlers.onClose).toHaveBeenCalledTimes(3);
});

test('Privacy Policy opens the page of the documentation site', async () => {
  withHost();
  const open = jest.spyOn(require('../../host/app'), 'openExternal').mockResolvedValue(undefined);
  const tree = await render();
  await press(tree, 'Privacy Policy');
  expect(open).toHaveBeenCalledWith('https://joaovcoelho.github.io/BRcode/help/privacy');
  open.mockRestore();
});

test('every control has an accessibility label', async () => {
  withHost();
  const tree = await render();
  const controls = [...tree.root.findAllByType(Pressable), ...tree.root.findAllByType(TextInput)];
  expect(controls.length).toBeGreaterThan(5);
  expect(controls.filter(control => !control.props.accessibilityLabel)).toEqual([]);
});

test('the page draws its arrows and chevrons as icons, never as typed characters', async () => {
  withHost();
  const tree = await render();
  const typed = /[←▴▾▸]/;
  expect(texts(tree).filter(text => typed.test(text))).toEqual([]);
  await press(tree, 'Table of contents');
  expect(texts(tree).filter(text => typed.test(text))).toEqual([]);
});

test('settingLine finds a flat or nested key, 0 when unset', () => {
  expect(settingLine('{\n"files.exclude": {}\n}', 'files.exclude')).toBe(2);
  expect(settingLine('{\n  "files": {\n    "exclude": {}\n  }\n}', 'files.exclude')).toBe(3);
  expect(settingLine('{}', 'files.exclude')).toBe(0);
});

const flat = (node: {props: {style?: unknown}}) => (StyleSheet.flatten(node.props.style as object) ?? {}) as {[key: string]: unknown};
const textStyle = (tree: Tree, text: string) => flat(tree.root.findAllByType(Text).find(t => [t.props.children].flat().join('') === text)!);
const theme = (id: string) => {
  mockValues['workbench.colorTheme'] = id;
  refreshChrome();
};
const floating = (tree: Tree) => tree.root.findAll(n => n.type === View && flat(n).position === 'absolute' && flat(n).maxHeight !== undefined);

test('US1-AC1: Dark 2026 names, text, hint and fields have the colours of the table', async () => {
  const tree = await render('editor.tabSize');
  expect(textStyle(tree, 'Settings').color).toBe('#ffffff');
  expect(flat(tree.root.findAllByType(Text).find(t => [t.props.children].flat().includes('Tab Size'))!).color).toBe('#ffffff');
  expect(textStyle(tree, 'Editor: ').color).toBe('#bfbfbf');
  expect(textStyle(tree, 'editor.tabSize').color).toBe('#bfbfbf');
  for (const label of ['Search settings', 'editor.tabSize']) {
    expect(input(tree, label).props.placeholderTextColor).toBe('#8c8c8c');
    expect(flat(input(tree, label))).toMatchObject({backgroundColor: '#191a1b', borderWidth: 1, borderColor: '#8c8c8c'});
  }
});

test('US1-AC2: a switch is drawn with the theme colours and writes on and off', async () => {
  const tree = await render('editor.minimap.enabled');
  const pill = () => flat(toggle(tree).findAllByType(View).find(v => flat(v).width === 44)!);
  const thumb = () => flat(toggle(tree).findAllByType(View).find(v => flat(v).width === 16)!);
  expect(toggle(tree).props).toMatchObject({accessibilityLabel: 'editor.minimap.enabled', accessibilityState: {checked: false}});
  expect(flat(toggle(tree))).toMatchObject({minWidth: 48, minHeight: 48});
  expect(pill()).toMatchObject({borderColor: '#8c8c8c', borderWidth: 1});
  expect(pill().backgroundColor).toBeUndefined();
  expect(thumb().backgroundColor).toBe('#8c8c8c');
  await act(async () => toggle(tree).props.onPress());
  expect(mockUpdate).toHaveBeenLastCalledWith('editor.minimap.enabled', true, 'user');
  expect(toggle(tree).props.accessibilityState.checked).toBe(true);
  expect(pill().backgroundColor).toBe('#297aa0');
  expect(thumb()).toMatchObject({backgroundColor: '#ffffff', alignSelf: 'flex-end'});
  expect(texts(tree)).toContain('Modified');
  await act(async () => toggle(tree).props.onPress());
  expect(mockUpdate).toHaveBeenLastCalledWith('editor.minimap.enabled', false, 'user');
  expect(toggle(tree).props.accessibilityState.checked).toBe(false);
});

test('US1-AC6: a value that is not allowed shows in a message box and is not written', async () => {
  theme('Light Modern');
  const tree = await render('editor.tabSize');
  await submit(tree, 'editor.tabSize', '0');
  expect(textStyle(tree, 'Value must be greater than or equal to 1.')).toMatchObject({backgroundColor: '#f2dede', color: '#3b3b3b'});
  expect(flat(input(tree, 'editor.tabSize'))).toMatchObject({borderColor: '#f85149'});
  expect(mockUpdate).not.toHaveBeenCalled();
});

test('US1-AC7: a refused save shows in the message box and the switch stays off', async () => {
  const tree = await render('editor.minimap.enabled');
  mockUpdate.mockImplementationOnce(() => Promise.reject(new Error('settings.json has errors; not saved')));
  await act(async () => toggle(tree).props.onPress());
  expect(textStyle(tree, 'settings.json has errors; not saved')).toMatchObject({backgroundColor: '#3a1d1d', color: '#bfbfbf', borderColor: '#be1100'});
  expect(toggle(tree).props.accessibilityState.checked).toBe(false);
});

const OFFERED = ['Light 2026', 'Dark 2026', 'Dark+', 'Dark Modern', 'Light+', 'Light Modern'];
const choices = (tree: Tree) => tree.root.findAll(n => n.type === Pressable && n.props.accessibilityRole === 'menuitem');
const BOX = 'workbench.colorTheme: Dark 2026';

test('US2-AC1: the choices float under the box, as wide as it, with the current one marked', async () => {
  const tree = await render('workbench.colorTheme');
  expect(choices(tree)).toHaveLength(0);
  await press(tree, BOX);
  expect(choices(tree).map(c => c.props.accessibilityLabel)).toEqual(OFFERED);
  expect(choices(tree).filter(c => c.props.accessibilityState.selected).map(c => c.props.accessibilityLabel)).toEqual(['Dark 2026']);
  expect(flat(floating(tree)[0])).toMatchObject({left: 12, top: 148, width: 376, backgroundColor: '#191a1b', borderColor: '#8c8c8c', borderWidth: 1});
  const current = choices(tree)[1];
  expect(flat(current)).toMatchObject({backgroundColor: '#297aa0'});
  expect(flat(current.findByType(Text))).toMatchObject({color: '#ffffff'});
});

test('a search ends with the visit: Settings opens with every setting again', async () => {
  const tree = await render();
  await act(async () => input(tree, 'Search settings').props.onChangeText('scriptsscripts'));
  expect(texts(tree)).toContain('No Settings Found');
  await act(async () => tree.update(page({visible: false})));
  await act(async () => tree.update(page({visible: true})));
  expect(input(tree, 'Search settings').props.value).toBe('');
  expect(texts(tree)).toContain('Commonly Used');
});

test('the contents toggle starts at the left edge of the page, as the fields do', async () => {
  const toggle = byLabel(await render(''), 'Table of contents').find(n => flat(n).flexDirection === 'row')!;
  expect(flat(toggle)).toMatchObject({flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12});
  expect(flat(toggle).justifyContent).toBeUndefined();
});

test('US2-AC2: a tap on a choice closes the list, writes once and repaints', async () => {
  const tree = await render('workbench.colorTheme');
  await press(tree, BOX);
  await act(async () => {
    byLabel(tree, 'Light 2026')[0].props.onPress();
    refreshChrome();
  });
  expect(mockUpdate.mock.calls).toEqual([['workbench.colorTheme', 'Light 2026', 'user']]);
  expect(choices(tree)).toHaveLength(0);
  expect(byLabel(tree, 'workbench.colorTheme: Light 2026')).not.toHaveLength(0);
  expect(textStyle(tree, 'Settings').color).toBe('#1f1f1f');
  expect(texts(tree)).toContain('Modified');
});

test('US2-AC3, AC7: Back, a tap outside and a turned screen close only the list', async () => {
  const tree = await render('workbench.colorTheme');
  const window = Dimensions.get('window');
  for (const leave of [
    () => tree.root.findAll(n => typeof n.props.onRequestClose === 'function' && n.props.visible === true).at(-1)!.props.onRequestClose(),
    () => byLabel(tree, 'Dismiss menu')[0].props.onPress(),
    () => Dimensions.set({window: {...window, width: window.height, height: window.width}}),
  ]) {
    await press(tree, BOX);
    await act(async () => leave());
    expect(choices(tree)).toHaveLength(0);
  }
  await act(async () => Dimensions.set({window}));
  expect(mockUpdate).not.toHaveBeenCalled();
  expect(handlers.onClose).not.toHaveBeenCalled();
});

test('spec 012 US3-AC7: the pages that may run scripts are listed with their project, and each can be revoked', async () => {
  const none = await render('html preview');
  expect(texts(none)).toContain('No page may run scripts.');
  expect(texts(none)).not.toContain('No Settings Found');
  mockStorage['html.scripts'] = {'file:///data/a': {name: 'project A', files: {'dash/index.html': 'x', 'report.html': 'y'}}};
  const tree = await render('scripts');
  expect(texts(tree)).toEqual(expect.arrayContaining(['HTML Preview', 'Pages that may run scripts', 'dash/index.html', 'report.html', 'project A']));
  await press(tree, 'Revoke report.html in project A');
  expect(mockStorage['html.scripts']).toEqual({'file:///data/a': {name: 'project A', files: {'dash/index.html': 'x'}}});
  expect(texts(tree)).not.toContain('report.html');
});

test('US2-AC6: with the keyboard up, the list opens after it has closed', async () => {
  const tree = await render('workbench.colorTheme');
  let hidden!: () => void;
  const visible = jest.spyOn(Keyboard, 'isVisible').mockReturnValue(true);
  const listen = jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, run: () => void) => {
    hidden = event === 'keyboardDidHide' ? run : hidden;
    return {remove: jest.fn()};
  }) as never);
  const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
  await press(tree, BOX);
  expect(dismiss).toHaveBeenCalled();
  expect(choices(tree)).toHaveLength(0);
  await act(async () => {
    hidden();
    jest.advanceTimersByTime(20);
  });
  expect(choices(tree)).toHaveLength(OFFERED.length);
  [visible, listen, dismiss].forEach(spy => spy.mockRestore());
});

const ENABLED = 'brcode.keyboard.physicalKeyboard.enabled';
const DEVICES = 'brcode.keyboard.physicalKeyboard.devices';

/** The two rows as the extension host sends them (src/sidecar/configuration.ts). */
const withKeyboards = () =>
  mockInvoke.mockImplementation(name =>
    Promise.resolve(
      name === 'settingsModel'
        ? {
            toc: [{id: 'brcode', label: 'BRcode', settings: [ENABLED, DEVICES], children: []}],
            settings: [
              {key: ENABLED, title: '', type: 'boolean', default: true},
              {key: DEVICES, title: '', type: 'object', default: {}},
            ],
          }
        : null,
    ),
  );

test('US4-AC1: the general switch writes off', async () => {
  withKeyboards();
  const tree = await render(ENABLED);
  expect(texts(tree).join('')).toContain('Keyboard › Physical Keyboard: ');
  await act(async () => toggle(tree).props.onPress());
  expect(mockUpdate).toHaveBeenLastCalledWith(ENABLED, false, 'user');
});

test('US4-AC2: ticking a device writes true under its name', async () => {
  withKeyboards();
  mockValues[DEVICES] = {'Brand-music-box': false};
  const tree = await render(DEVICES);
  await press(tree, 'Brand-music-box');
  expect(mockUpdate).toHaveBeenLastCalledWith(DEVICES, {'Brand-music-box': true}, 'user');
});

test('US4-AC3: with no device there is a sentence and no box', async () => {
  withKeyboards();
  const tree = await render(DEVICES);
  expect(texts(tree)).toContain('No physical keyboard has been connected yet.');
  expect(tree.root.findAll(n => n.props.accessibilityRole === 'checkbox')).toHaveLength(0);
});

test('US4-AC5: both settings are found by "physical keyboard"', async () => {
  withKeyboards();
  await render();
  expect(keys('physical keyboard')).toEqual([ENABLED, DEVICES]);
});
