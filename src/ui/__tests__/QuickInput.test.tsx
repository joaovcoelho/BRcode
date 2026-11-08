/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {TextInput} from 'react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import ReactTestRenderer from 'react-test-renderer';
import {useExtensionFocus} from '../../services/extensionFocus';
import {showNextRequest, usePanels} from '../../services/panels';
import {ExtensionDetail} from '../ExtensionDetail';
import {showMessage} from '../../host/messages';
import {inputBox, quickPick, useExtensionPrompts} from '../../host/quickInput';
import {ExtensionRequests, QuickInput} from '../overlays/QuickInput';

// A prompt opens after the free-screen check, one tick later.
const tick = () => new Promise(resolve => setImmediate(resolve));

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
  ReactTestRenderer.act(() => useExtensionPrompts.setState({prompt: undefined, progress: {}}));
});

const ITEMS = [{handle: 1, label: 'A'}, {handle: 2, label: 'B'}];

test('tapping a row resolves its handle', async () => {
  let result!: Promise<unknown>;
  await ReactTestRenderer.act(async () => {
    result = quickPick({items: ITEMS});
    await tick();
    showNextRequest();
    await tick();
  });
  const tree = render();
  press(tree, 'B');
  await expect(result).resolves.toBe(2);
});

test('canPickMany with OK resolves the toggled handles', async () => {
  let result!: Promise<unknown>;
  await ReactTestRenderer.act(async () => {
    result = quickPick({items: ITEMS, canPickMany: true});
    await tick();
    showNextRequest();
    await tick();
  });
  const tree = render();
  press(tree, 'A');
  press(tree, 'OK');
  await expect(result).resolves.toEqual([1]);
});

test('a password input hides the text', async () => {
  await ReactTestRenderer.act(async () => {
    void inputBox({password: true});
    await tick();
    showNextRequest();
    await tick();
  });
  const tree = render();
  expect(tree.root.findByType(TextInput).props.secureTextEntry).toBe(true);
});

test('dismiss resolves undefined', async () => {
  let result!: Promise<unknown>;
  await ReactTestRenderer.act(async () => {
    result = inputBox({});
    await tick();
    showNextRequest();
    await tick();
  });
  const tree = render();
  ReactTestRenderer.act(() => {
    tree.root.findByProps({accessibilityLabel: 'Input'}).props.onKeyPress({nativeEvent: {key: 'Escape'}});
  });
  await expect(result).resolves.toBeUndefined();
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
  expect(JSON.stringify(chip.toJSON())).toContain('needs your input');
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
  expect(JSON.stringify(chip.toJSON())).toContain('#c72e2e');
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
