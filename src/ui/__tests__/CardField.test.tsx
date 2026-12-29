/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet, Text} from 'react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import ReactTestRenderer from 'react-test-renderer';
import {CardField, CardModal} from '../overlays/CardModal';

const METRICS = {frame: {x: 0, y: 0, width: 900, height: 400}, insets: {top: 0, left: 0, right: 0, bottom: 0}};
const act = ReactTestRenderer.act;

test('field and buttons share a row only when the keyboard leaves little height', () => {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    tree = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={METRICS}>
        <CardModal visible onClose={jest.fn()} title="New folder">
          <CardField field={<Text>field</Text>} buttons={<Text>buttons</Text>} />
        </CardModal>
      </SafeAreaProvider>,
    );
  });
  const height = (value: number) => act(() => tree.root.find(n => n.props.accessibilityLabel === 'Dismiss New folder' && n.props.onLayout).props.onLayout({nativeEvent: {layout: {height: value}}}));
  const direction = () => StyleSheet.flatten(tree.root.findByType(CardField).children.map(c => (c as ReactTestRenderer.ReactTestInstance).props.style)[0])?.flexDirection;
  height(700);
  expect(direction()).toBeUndefined();
  height(130);
  expect(direction()).toBe('row');
  act(() => tree.unmount());
});
