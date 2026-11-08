/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {TextInput} from 'react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import ReactTestRenderer from 'react-test-renderer';
import {inputBox, quickPick, useExtensionPrompts} from '../../host/quickInput';
import {QuickInput} from '../overlays/QuickInput';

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
  ReactTestRenderer.act(() => {
    result = quickPick({items: ITEMS});
  });
  const tree = render();
  press(tree, 'B');
  await expect(result).resolves.toBe(2);
});

test('canPickMany with OK resolves the toggled handles', async () => {
  let result!: Promise<unknown>;
  ReactTestRenderer.act(() => {
    result = quickPick({items: ITEMS, canPickMany: true});
  });
  const tree = render();
  press(tree, 'A');
  press(tree, 'OK');
  await expect(result).resolves.toEqual([1]);
});

test('a password input hides the text', () => {
  ReactTestRenderer.act(() => {
    void inputBox({password: true});
  });
  const tree = render();
  expect(tree.root.findByType(TextInput).props.secureTextEntry).toBe(true);
});

test('dismiss resolves undefined', async () => {
  let result!: Promise<unknown>;
  ReactTestRenderer.act(() => {
    result = inputBox({});
  });
  const tree = render();
  ReactTestRenderer.act(() => {
    tree.root.findByProps({accessibilityLabel: 'Input'}).props.onKeyPress({nativeEvent: {key: 'Escape'}});
  });
  await expect(result).resolves.toBeUndefined();
});
