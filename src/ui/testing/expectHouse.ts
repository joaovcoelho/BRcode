/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet, Text} from 'react-native';
import type ReactTestRenderer from 'react-test-renderer';
import {Button} from '../Button';
import {Pressable} from '../Pressable';

/** US4-AC2: the button with this spoken label is the house one: drawn 38, text 13, radius 4, touch 48. */
export function expectHouse(tree: ReactTestRenderer.ReactTestRenderer, spoken: string) {
  const [button] = tree.root.findAll(n => n.type === Button && (n.props.accessibilityLabel ?? n.props.label) === spoken);
  expect(button?.props.label).toBeDefined();
  const face = button.findByProps({testID: 'button-face'});
  expect(StyleSheet.flatten(face.props.style)).toMatchObject({minHeight: 38, borderRadius: 4});
  // The icon is a Text too; the label is the last one.
  expect(StyleSheet.flatten(face.findAllByType(Text).at(-1)!.props.style).fontSize).toBe(13);
  expect(StyleSheet.flatten(button.findByType(Pressable).props.style)).toMatchObject({minHeight: 48, minWidth: 48});
}
