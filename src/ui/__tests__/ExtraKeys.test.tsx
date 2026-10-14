/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {ScrollView} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import {EDITOR_KEYS, ExtraKeys} from '../ExtraKeys';
import {EXTRA_KEYS_HEIGHT} from '../layout';

function render(el: React.ReactElement) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(el);
  });
  return tree;
}

test('the row is hidden while the keyboard is hidden or the editor is not focused', () => {
  const onKey = jest.fn();
  expect(render(<ExtraKeys mode="editor" keyboardHeight={0} focused onKey={onKey} />).toJSON()).toBeNull();
  expect(
    render(<ExtraKeys mode="editor" keyboardHeight={300} focused={false} onKey={onKey} />).toJSON(),
  ).toBeNull();
});

test('the editor row lists Esc, Tab, arrows then the coding symbols, each labelled and 44 dp', () => {
  const tree = render(<ExtraKeys mode="editor" keyboardHeight={300} focused onKey={jest.fn()} />);
  expect(EDITOR_KEYS.map(k => k.key)).toEqual([
    'Escape', 'Tab', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'ArrowRight',
    ...'{}()[]<>;:"\'=/\\|&_-'.split(''),
  ]);
  expect(new Set(EDITOR_KEYS.map(k => k.a11y)).size).toBe(EDITOR_KEYS.length);
  for (const k of EDITOR_KEYS) {
    // Not focusable: a tap must leave Android focus (and the IME) on the Monaco WebView.
    const button = tree.root.findAllByProps({accessibilityLabel: k.a11y})[0];
    expect(button.props.focusable).toBe(false);
    expect(button.props.accessibilityRole).toBe('button');
  }
  expect(tree.root.findAllByProps({accessibilityLabel: 'Left arrow'}).length).toBeGreaterThan(0);
  const scroll = tree.root.findByType(ScrollView);
  expect(scroll.props.horizontal).toBe(true);
  expect(scroll.props.keyboardShouldPersistTaps).toBe('always');
  expect(EXTRA_KEYS_HEIGHT).toBe(44);
});

test('pressing a key reports its key name without anything else', () => {
  const onKey = jest.fn();
  const tree = render(<ExtraKeys mode="editor" keyboardHeight={300} focused onKey={onKey} />);
  ReactTestRenderer.act(() => tree.root.findAllByProps({accessibilityLabel: 'Tab'})[0].props.onPress());
  ReactTestRenderer.act(() =>
    tree.root.findAllByProps({accessibilityLabel: 'Open brace'})[0].props.onPress(),
  );
  expect(onKey.mock.calls).toEqual([['Tab'], ['{']]);
});
