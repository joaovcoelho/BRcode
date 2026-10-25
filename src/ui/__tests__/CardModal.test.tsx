/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {ScrollView, Text} from 'react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import ReactTestRenderer from 'react-test-renderer';
import {CardModal} from '../overlays/CardModal';

const METRICS = {frame: {x: 0, y: 0, width: 400, height: 800}, insets: {top: 0, left: 0, right: 0, bottom: 0}};

function render(el: React.ReactElement) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(<SafeAreaProvider initialMetrics={METRICS}>{el}</SafeAreaProvider>);
  });
  return tree;
}

test('the card wraps its content in a ScrollView by default', () => {
  const tree = render(
    <CardModal visible onClose={jest.fn()} title="T">
      <Text>body</Text>
    </CardModal>,
  );
  expect(tree.root.findAllByType(ScrollView)).toHaveLength(1);
});

test('scroll={false} leaves scrolling to the content, so a WebView inside gets its own drags', () => {
  const tree = render(
    <CardModal visible onClose={jest.fn()} title="T" scroll={false}>
      <Text>body</Text>
    </CardModal>,
  );
  expect(tree.root.findAllByType(ScrollView)).toHaveLength(0);
  expect(JSON.stringify(tree.toJSON())).toContain('body');
});
