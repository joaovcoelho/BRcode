/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import ReactTestRenderer from 'react-test-renderer';
import {Alert, StyleSheet, TextInput} from 'react-native';
import {ScmView} from '../ScmView';

jest.mock('../../host/scm', () => ({
  ScmError: class extends Error {},
  initScm: jest.fn(async () => ({})),
  refreshScm: jest.fn(async () => ({})),
  log: jest.fn(async () => [{hash: 'abc1234', subject: 'docs'}]),
  discard: jest.fn((changes: unknown[], confirm: (names: string[]) => Promise<boolean>) =>
    confirm(['foo.ts']),
  ),
  stage: jest.fn(),
  unstage: jest.fn(),
  commit: jest.fn(),
  setIdentity: jest.fn(),
}));
const host = jest.requireMock('../../host/scm');

const FOO = {uri: 'file:///w/foo.ts', status: 'M' as const, staged: false};
const base = {branch: 'main', ahead: 0, behind: 0, changes: [FOO]};

async function render(scm: typeof base & {code?: 'NO_REPO'}) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    tree = ReactTestRenderer.create(<ScmView scm={scm} onOpenDiff={jest.fn()} onStatus={jest.fn()} />);
  });
  return tree;
}

test('NO_REPO offers Initialize Repository, which runs git init', async () => {
  const tree = await render({...base, changes: [], code: 'NO_REPO'});
  await ReactTestRenderer.act(async () => {
    tree.root.findByProps({accessibilityLabel: 'Git: Initialize Repository'}).props.onPress();
  });
  expect(host.initScm).toHaveBeenCalled();
});

test('Discard asks first; Cancel resolves false', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const tree = await render(base);
  await ReactTestRenderer.act(async () => {
    tree.root.findByProps({accessibilityLabel: 'Discard foo.ts'}).props.onPress();
  });
  expect(alert.mock.calls[0][1]).toContain('This cannot be undone.');
  const buttons = alert.mock.calls[0][2] as Array<{text: string; onPress: () => void}>;
  await ReactTestRenderer.act(async () => buttons.find(b => b.text === 'Cancel')!.onPress());
  await expect(host.discard.mock.results[0].value).resolves.toBe(false);
});

test('Commit is disabled without a message, and the log shows the subject', async () => {
  const tree = await render(base);
  expect(tree.root.findByProps({testID: 'scm-commit'}).props.disabled).toBe(true);
  expect(tree.root.findByProps({testID: 'scm-log-abc1234'}).props.children[1]).toBe('docs');
});

test('US1-AC8: the Source Control field has the outline and hint colour of Dark 2026', async () => {
  const field = (await render(base)).root.findByType(TextInput);
  expect(field.props.placeholderTextColor).toBe('#8c8c8c');
  expect(StyleSheet.flatten(field.props.style)).toMatchObject({borderWidth: 1, borderColor: '#8c8c8c'});
});

test('a commit message survives closing the view', async () => {
  const first = await render(base);
  await ReactTestRenderer.act(async () => first.root.findByProps({testID: 'scm-message'}).props.onChangeText('wip: parser'));
  await ReactTestRenderer.act(async () => first.unmount());
  const second = await render(base);
  expect(second.root.findByProps({testID: 'scm-message'}).props.value).toBe('wip: parser');
  await ReactTestRenderer.act(async () => second.root.findByProps({testID: 'scm-message'}).props.onChangeText(''));
});
