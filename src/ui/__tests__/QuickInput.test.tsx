/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {expectHouse} from '../testing/expectHouse';
import {Keyboard, Modal, StyleSheet, TextInput} from 'react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import ReactTestRenderer from 'react-test-renderer';
import {useExtensionFocus} from '../../services/extensionFocus';
import {showNextRequest, usePanels} from '../../services/panels';
import {ExtensionDetail} from '../ExtensionDetail';
import {showMessage} from '../../host/messages';
import {inputBox as hostInputBox, quickPick as hostQuickPick, useExtensionPrompts} from '../../host/quickInput';
import {chromeTokens} from '../../host/themes';
import {ExtensionName} from '../ExtensionName';
import {refreshChrome} from '../shell/useChrome';
import {ACTIVITY_BAR_SIZE, STATUS_BAR_HEIGHT} from '../layout';
import {QuickAccess} from '../overlays/QuickAccess';
import {showQuickAccess} from '../quickAccess';
import {ExtensionRequests, QuickInput} from '../overlays/QuickInput';
import {NameDialog, VsixDialog} from '../shell/Dialogs';

// ExtensionDetail renders README markdown in a WebView.
jest.mock('react-native-webview', () => ({WebView: () => null}));
jest.mock('../../host/files', () => ({}));
jest.mock('../explorer', () => ({}));

let mockTheme = 'Dark 2026';
jest.mock('../../host/configuration', () => ({
  ...jest.requireActual('../../host/configuration'),
  getConfiguration: (key: string) => {
    if (key === 'window.autoDetectColorScheme') {
      return false;
    }
    return key === 'workbench.colorTheme' ? mockTheme : undefined;
  },
}));

const DARK = chromeTokens('Dark 2026');
const LIGHT = chromeTokens('Light 2026');

// A prompt opens after the free-screen check, one tick later.
const tick = () => new Promise(resolve => setImmediate(resolve));

let next = 1;
const send = jest.fn();
const quickPick = (args: object) => hostQuickPick({id: next++, ...args}, send);
const inputBox = (args: object) => hostInputBox({id: next++, ...args}, send);
const shown = () => useExtensionPrompts.getState().prompt as any;

const METRICS = {frame: {x: 0, y: 0, width: 400, height: 800}, insets: {top: 0, left: 0, right: 0, bottom: 0}};

function render() {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={METRICS}>
        <QuickInput />
      </SafeAreaProvider>,
    );
  });
  return tree;
}

function press(tree: ReactTestRenderer.ReactTestRenderer, label: string) {
  ReactTestRenderer.act(() => {
    tree.root.findByProps({accessibilityLabel: label}).props.onPress();
  });
}

afterEach(() => {
  send.mockReset();
  ReactTestRenderer.act(() => useExtensionPrompts.setState({prompt: undefined, progress: {}}));
});

const ITEMS = [{handle: 1, label: 'A'}, {handle: 2, label: 'B'}];

async function open(start: () => unknown) {
  await ReactTestRenderer.act(async () => {
    start();
    await tick();
    showNextRequest();
    await tick();
  });
  return render();
}

test('tapping a row selects its handle and accepts', async () => {
  const tree = await open(() => quickPick({items: ITEMS}));
  const id = shown().id;
  press(tree, 'B');
  expect(send.mock.calls).toEqual([
    [id, {event: 'selection', handles: [2]}],
    [id, {event: 'accept'}],
  ]);
});

test('canPickMany shows a checkbox per row and OK accepts the toggled handles', async () => {
  const tree = await open(() => quickPick({items: ITEMS, canPickMany: true, selected: [2]}));
  const id = shown().id;
  const box = (label: string) => tree.root.findByProps({accessibilityLabel: label}).props.accessibilityState.checked;
  expect([box('A'), box('B')]).toEqual([false, true]);
  press(tree, 'A');
  expect(box('A')).toBe(true);
  press(tree, 'OK');
  expect(send.mock.calls).toEqual([
    [id, {event: 'selection', handles: [2, 1]}],
    [id, {event: 'accept'}],
  ]);
});

test('step, Back and a validation message show, and Back sends the back button', async () => {
  const tree = await open(() =>
    quickPick({items: ITEMS, step: 2, totalSteps: 3, buttons: [{handle: -1}], validationMessage: 'Name taken', severity: 3}),
  );
  expect(JSON.stringify(tree.toJSON())).toContain('Step 2/3');
  const line = tree.root.findByProps({accessibilityLabel: 'Validation message'});
  expect(StyleSheet.flatten(line.props.style).color).toBe(DARK.error);
  expect(JSON.stringify(tree.root.findByProps({accessibilityLabel: 'Back'}).findByType('Text' as never).props.style)).toContain(DARK.link);
  press(tree, 'Back');
  expect(send).toHaveBeenCalledWith(shown().id, {event: 'button', handle: -1});
});

test('warning and info messages use their own colours', async () => {
  const tree = await open(() => quickPick({items: ITEMS, validationMessage: 'Careful', severity: 2}));
  expect(StyleSheet.flatten(tree.root.findByProps({accessibilityLabel: 'Validation message'}).props.style).color).toBe(DARK.warn);
  ReactTestRenderer.act(() => useExtensionPrompts.setState({prompt: {...shown(), validation: {message: 'FYI', severity: 1}}}));
  expect(StyleSheet.flatten(tree.root.findByProps({accessibilityLabel: 'Validation message'}).props.style).color).toBe(DARK.fgMuted);
});

test('a separator shows its label in capitals and is not tappable', async () => {
  const tree = await open(() => quickPick({items: [{separator: true, label: 'Recent'}, ...ITEMS]}));
  const label = tree.root.findByProps({children: 'RECENT'});
  expect(label.props.onPress).toBeUndefined();
  expect(tree.root.findAllByProps({accessibilityLabel: 'Recent'})).toHaveLength(0);
});

test('typing in the filter sends the value, and the filter hides rows', async () => {
  const tree = await open(() => quickPick({items: ITEMS}));
  ReactTestRenderer.act(() => tree.root.findByProps({accessibilityLabel: 'Filter'}).props.onChangeText('b'));
  expect(send).toHaveBeenCalledWith(shown().id, {event: 'value', value: 'b'});
  expect(tree.root.findAllByProps({accessibilityLabel: 'A'})).toHaveLength(0);
});

test.each([
  ['Filter', () => quickPick({items: ITEMS})],
  ['Input', () => inputBox({})],
])('the %s field opens without the keyboard; a tap turns it on and focuses again', async (label, start) => {
  const tree = await open(start);
  const field = () => tree.root.findByType(TextInput);
  expect(field().props.accessibilityLabel).toBe(label);
  expect(field().props.showSoftInputOnFocus).toBe(false);
  const input = field().instance as {focus: jest.Mock; blur: jest.Mock};
  const calls: string[] = [];
  jest.spyOn(input, 'blur').mockImplementation(() => calls.push('blur'));
  jest.spyOn(input, 'focus').mockImplementation(() => calls.push('focus'));
  ReactTestRenderer.act(() => field().props.onPressIn());
  expect(field().props.showSoftInputOnFocus).toBe(true);
  expect(calls).toEqual(['blur', 'focus']);
});

const noop = () => {};

test.each([
  ['Search', <QuickAccess folderId={undefined} walk={async () => []} editorLines={async () => null} keys={[]} onOpenFile={noop} onFileGone={noop} onRun={noop} onSearchText={noop} onOpenSymbol={noop} onGotoLine={noop} />],
  ['Name', <NameDialog kind="file" value="" onValue={noop} onClose={noop} onOk={noop} />],
  ['VSIX', <VsixDialog visible error="" path="" onPath={noop} onClose={noop} onInstall={noop} />],
])('the %s field the user opens keeps the keyboard (R4)', async (_name, element) => {
  ReactTestRenderer.act(() => showQuickAccess(''));
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(<SafeAreaProvider initialMetrics={METRICS}>{element}</SafeAreaProvider>);
  });
  const field = tree.root.findByType(TextInput);
  // The search list takes the focus when its window is there.
  const onShow = tree.root.findAllByType(Modal).find(m => m.props.onShow)?.props.onShow;
  if (onShow) {
    const focus = jest.spyOn(field.instance as {focus: () => void}, 'focus').mockImplementation(() => {});
    focus.mockClear();
    ReactTestRenderer.act(() => onShow());
    await new Promise<void>(resolve => setTimeout(resolve, 100));
    expect(focus).toHaveBeenCalled();
  } else {
    expect(field.props.autoFocus).toBe(true);
  }
  expect(field.props.showSoftInputOnFocus).toBeUndefined();
  ReactTestRenderer.act(() => tree.unmount());
});

const face = (tree: ReactTestRenderer.ReactTestRenderer) => StyleSheet.flatten(tree.root.findAllByProps({testID: 'button-face'})[0].props.style);

test('a password input hides the text and OK accepts', async () => {
  const tree = await open(() => inputBox({password: true}));
  expect(tree.root.findByType(TextInput).props.secureTextEntry).toBe(true);
  expect(face(tree).backgroundColor).toBe(DARK.primaryBg);
  expectHouse(tree, 'OK'); // US4-AC2
  press(tree, 'OK');
  expect(send).toHaveBeenCalledWith(shown().id, {event: 'accept'});
});

test('a light theme paints the card and the OK button from the light tokens', async () => {
  mockTheme = 'Light 2026';
  ReactTestRenderer.act(() => refreshChrome());
  try {
    const tree = await open(() => inputBox({}));
    expect(face(tree).backgroundColor).toBe(LIGHT.primaryBg);
    expect(JSON.stringify(tree.toJSON())).not.toContain(DARK.card);
  } finally {
    mockTheme = 'Dark 2026';
    ReactTestRenderer.act(() => refreshChrome());
  }
});

test('dismiss tells the sidecar to hide and closes the card', async () => {
  const tree = await open(() => inputBox({}));
  const id = shown().id;
  ReactTestRenderer.act(() => {
    tree.root.findByProps({accessibilityLabel: 'Input'}).props.onKeyPress({nativeEvent: {key: 'Escape'}});
  });
  expect(send).toHaveBeenCalledWith(id, {event: 'hide'});
  expect(shown()).toBeUndefined();
});

function openChip(chip: ReactTestRenderer.ReactTestRenderer) {
  return ReactTestRenderer.act(async () => {
    chip.root.findByProps({accessibilityLabel: 'Open extension request'}).props.onPress();
    await tick();
  });
}

test('without an extension id the chip opens the prompt, which shows the name and the reason', async () => {
  usePanels.setState({open: 0, waiting: [], chipHidden: false, direct: {until: 0}});
  let chip!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    void inputBox({prompt: 'Token', extensionName: 'Ext'});
    await tick();
    chip = ReactTestRenderer.create(<ExtensionRequests />);
  });
  expect(JSON.stringify(chip.toJSON())).toContain('needs your attention');
  await openChip(chip);
  expect(useExtensionPrompts.getState().prompt?.kind).toBe('input');
  expect(chip.toJSON()).toBeNull();
  const text = JSON.stringify(render().toJSON());
  expect(text).toContain('Ext');
  expect(text).toContain('Token');
});

test('with an extension id the chip asks for that extension page', async () => {
  usePanels.setState({open: 0, waiting: [], chipHidden: false, direct: {until: 0}});
  useExtensionFocus.setState({extensionId: undefined});
  let chip!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    void inputBox({extensionId: 'a.b', extensionName: 'Ext'});
    await tick();
    chip = ReactTestRenderer.create(<ExtensionRequests />);
  });
  await openChip(chip);
  expect(useExtensionFocus.getState().extensionId).toBe('a.b');
  expect(usePanels.getState().waiting).toHaveLength(1);
});

test('Dismiss hides the chip and the request stays', async () => {
  usePanels.setState({open: 0, waiting: [], chipHidden: false, direct: {until: 0}});
  let chip!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    void inputBox({extensionName: 'Ext'});
    await tick();
    chip = ReactTestRenderer.create(<ExtensionRequests />);
  });
  press(chip, 'Dismiss');
  expect(chip.toJSON()).toBeNull();
  expect(usePanels.getState().waiting).toHaveLength(1);
});

test('the extension page lists a waiting request and Respond opens the prompt', async () => {
  usePanels.setState({open: 0, waiting: [], chipHidden: false, direct: {until: 0}});
  const detail = {id: 'a.b', name: 'Ext', publisher: 'P', version: '1', description: '', downloads: 1, verified: true, license: 'MIT', readme: ''};
  let page!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    void inputBox({extensionId: 'a.b', extensionName: 'Ext', password: true, prompt: 'Token'});
    await tick();
    page = ReactTestRenderer.create(<ExtensionDetail detail={detail as any} onBack={jest.fn()} onInstall={jest.fn()} onUninstall={jest.fn()} />);
  });
  const text = JSON.stringify(page.toJSON());
  expect(text).toContain('Needs your attention');
  expect(text).toContain('Enter a password');
  expectHouse(page, 'Respond to Ext'); // US4-AC2
  await ReactTestRenderer.act(async () => {
    page.root.findByProps({accessibilityLabel: 'Respond to Ext'}).props.onPress();
    await tick();
  });
  expect(useExtensionPrompts.getState().prompt?.kind).toBe('input');
});

test('the chip is red for an error message and hidden while the Extensions drawer is open', async () => {
  usePanels.setState({open: 0, waiting: [], chipHidden: false, direct: {until: 0}});
  useExtensionFocus.setState({drawerOpen: false});
  let chip!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    void showMessage({severity: 3, message: 'Broke', extensionName: 'Ext'}, jest.fn());
    await tick();
    chip = ReactTestRenderer.create(<ExtensionRequests />);
  });
  expect(JSON.stringify(chip.toJSON())).toContain('reported a problem');
  expect(JSON.stringify(chip.toJSON())).toContain(DARK.errorChip);
  ReactTestRenderer.act(() => useExtensionFocus.setState({drawerOpen: true}));
  expect(chip.toJSON()).toBeNull();
  ReactTestRenderer.act(() => useExtensionFocus.setState({drawerOpen: false}));
});

test('a long name is shortened on the chip and the arrow shows the capped full name', async () => {
  usePanels.setState({open: 0, waiting: [], chipHidden: false, direct: {until: 0}});
  useExtensionFocus.setState({drawerOpen: false});
  const long = 'N'.repeat(200);
  let chip!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    void showMessage({severity: 3, message: 'Broke', extensionName: long}, jest.fn());
    await tick();
    chip = ReactTestRenderer.create(<ExtensionRequests />);
  });
  expect(JSON.stringify(chip.toJSON())).toContain(`${'N'.repeat(21)}…`);
  expect(JSON.stringify(chip.toJSON())).not.toContain('N'.repeat(30));
  ReactTestRenderer.act(() => chip.root.findByProps({accessibilityLabel: 'Show full name'}).props.onPress());
  expect(JSON.stringify(chip.toJSON())).toContain(`${'N'.repeat(59)}…`);
  expect(JSON.stringify(chip.toJSON())).not.toContain('N'.repeat(60));
});

test('a short name shows no arrow', async () => {
  usePanels.setState({open: 0, waiting: [], chipHidden: false, direct: {until: 0}});
  let chip!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    void showMessage({severity: 3, message: 'Broke', extensionName: 'Claude Code'}, jest.fn());
    await tick();
    chip = ReactTestRenderer.create(<ExtensionRequests />);
  });
  expect(chip.root.findAllByProps({accessibilityLabel: 'Show full name'})).toHaveLength(0);
});

async function chipWithRequest() {
  usePanels.setState({open: 0, waiting: [], chipHidden: false, direct: {until: 0}});
  let chip!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    void inputBox({extensionName: 'Ext'});
    await tick();
    chip = ReactTestRenderer.create(<ExtensionRequests />);
  });
  return chip;
}

const chipStyle = (chip: ReactTestRenderer.ReactTestRenderer) =>
  StyleSheet.flatten(chip.root.findByProps({accessibilityLabel: 'Open extension request'}).parent!.props.style);

test('the chip sits 12 px above the status bar and the activity bar', async () => {
  const chip = await chipWithRequest();
  expect(chipStyle(chip).bottom).toBe(12 + STATUS_BAR_HEIGHT + ACTIVITY_BAR_SIZE);
  expect(chipStyle(chip).elevation).toBe(8);
});

test('with the keyboard open and little room the chip collapses to a "!" button', async () => {
  const listeners: Record<string, (e: unknown) => void> = {};
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, fn: (e: unknown) => void) => {
    listeners[name] = fn;
    return {remove: jest.fn()};
  }) as never);
  const keyboardChip = await chipWithRequest();
  await ReactTestRenderer.act(async () => {
    listeners.keyboardDidShow({endCoordinates: {height: 1000}});
  });
  expect(JSON.stringify(keyboardChip.toJSON())).not.toContain('needs your attention');
  const button = keyboardChip.root.findByProps({accessibilityLabel: 'Open extension request'});
  expect(StyleSheet.flatten(button.props.style).width).toBe(44);
  jest.restoreAllMocks();
});

test('ExtensionName onColor renders white', () => {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(<ExtensionName onColor>Ext</ExtensionName>);
  });
  expect(StyleSheet.flatten(tree.root.findByType('Text' as never).props.style).color).toBe(DARK.buttonFg);
});

test('OK is greyed out and does nothing while the extension disables the input', async () => {
  usePanels.setState({open: 0, waiting: [], chipHidden: false, direct: {until: 0}});
  const tree = await open(() => inputBox({enabled: false}));
  const ok = tree.root.findAllByProps({accessibilityLabel: 'OK'})[0];
  expect(face(tree).opacity).toBe(0.5);
  expect(ok.props.disabled).toBe(true);
  expect(ok.props.onPress).toBeUndefined();
});

test('an app list with filterFrom shows the filter only from that many rows', () => {
  const tree = render();
  const open = (rows: number) =>
    ReactTestRenderer.act(() =>
      useExtensionPrompts.setState({
        prompt: {
          kind: 'pick', id: -1, extensionName: 'BRcode', reason: 'Hosts', back: false, busy: false, enabled: true,
          canPickMany: false, selected: [], filterFrom: 5, send,
          items: Array.from({length: rows}, (_, handle) => ({handle, label: `h${handle}`})),
        },
      }),
    );
  open(4);
  expect(tree.root.findAllByProps({accessibilityLabel: 'Filter'})).toHaveLength(0);
  open(5);
  expect(tree.root.findAllByProps({accessibilityLabel: 'Filter'}).length).toBeGreaterThan(0);
});
