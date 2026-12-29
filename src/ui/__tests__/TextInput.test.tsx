/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import fs from 'fs';
import path from 'path';
import {TextInput as RNTextInput} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import {TextInput} from '../TextInput';

const propsOf = (el: React.ReactElement) => {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(el);
  });
  return tree.root.findByType(RNTextInput).props;
};

test('no keyboard changes what is typed in a field', () => {
  expect(propsOf(<TextInput />)).toMatchObject({autoCorrect: false, autoCapitalize: 'none', autoComplete: 'off', spellCheck: false, keyboardType: 'visible-password'});
  expect(propsOf(<TextInput secureTextEntry />).keyboardType).toBeUndefined();
});

test('a field is spoken by its label, or by its hint when it has none', () => {
  expect(propsOf(<TextInput placeholder="Message" />).accessibilityLabel).toBe('Message');
  expect(propsOf(<TextInput placeholder="echo hi" accessibilityLabel="Terminal command" />).accessibilityLabel).toBe('Terminal command');
});

test('every field of the app is that field', () => {
  const root = path.resolve(__dirname, '..');
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, {withFileTypes: true}).flatMap(e => (e.isDirectory() ? (e.name === '__tests__' ? [] : walk(path.join(dir, e.name))) : e.name.endsWith('.tsx') ? [path.join(dir, e.name)] : []));
  const own = walk(root).filter(file => /import \{[^}]*\bTextInput\b(?! as)[^}]*\} from 'react-native'/.test(fs.readFileSync(file, 'utf8')));
  expect(own).toEqual([]);
});
