/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import ReactTestRenderer from 'react-test-renderer';
import { haptic } from '../../host/app';
import { Pressable } from '../Pressable';

jest.mock('../../host/app', () => ({ haptic: jest.fn() }));
jest.mock('../shell/useChrome', () => ({ useThemeTokens: () => ({ ripple: '#ffffff33' }) }));

const inner = (element: React.ReactElement) => {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(element);
  });
  return tree.root.findAll((n) => n.props.android_ripple !== undefined || 'android_ripple' in n.props)[0];
};

test('a long press fires the haptic, then the handler', () => {
  const order: string[] = [];
  (haptic as jest.Mock).mockImplementation(() => order.push('haptic'));
  const node = inner(<Pressable onLongPress={() => order.push('handler')} />);
  node.props.onLongPress({});
  expect(haptic).toHaveBeenCalledWith('longPress');
  expect(order).toEqual(['haptic', 'handler']);
});

test('no onLongPress stays undefined, so plain taps are not delayed', () => {
  expect(inner(<Pressable onPress={() => {}} />).props.onLongPress).toBeUndefined();
});

test('the ripple is on by default and off for feedback={false}', () => {
  expect(inner(<Pressable />).props.android_ripple).toEqual({ color: '#ffffff33', foreground: true });
  expect(inner(<Pressable feedback={false} />).props.android_ripple).toBeUndefined();
});
