/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';

jest.mock('../../host/extHost', () => ({invokeMainThread: jest.fn(async () => undefined)}));

import {handleStatusEvent, resetStatusEntries} from '../../host/statusEntries';
import {StatusEntries, entryText} from '../StatusEntries';
import {Pressable} from '../Pressable';

const {invokeMainThread} = jest.requireMock('../../host/extHost');

const put = (id: string, over: object = {}) =>
  ReactTestRenderer.act(() => {
    handleStatusEvent({type: 'statusEntry', entry: {id, name: id, text: id, alignLeft: true, ...over}});
  });

const trees: ReactTestRenderer.ReactTestRenderer[] = [];
const render = (alignLeft: boolean) => {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(<StatusEntries alignLeft={alignLeft} />);
  });
  trees.push(tree);
  return tree;
};

const labels = (tree: ReactTestRenderer.ReactTestRenderer) =>
  tree.root.findAll((n) => n.type !== Pressable && typeof n.props.accessibilityLabel === 'string' && n.props.onPress).map((n) => n.props.accessibilityLabel);

afterEach(() => {
  ReactTestRenderer.act(() => trees.splice(0).forEach((t) => t.unmount()));
});

beforeEach(() => {
  resetStatusEntries();
  invokeMainThread.mockClear();
});

test('codicon syntax is removed and the text is trimmed', () => {
  expect(entryText('$(sync~spin) Syncing $(check)')).toBe('Syncing');
  expect(entryText('$(a-b)')).toBe('');
});

test('one side shows its entries by priority, highest first, and ignores the other side', () => {
  put('low', {priority: 1});
  put('high', {priority: 9});
  put('none');
  put('right', {alignLeft: false, priority: 100});
  expect(labels(render(true))).toEqual(['Status: high', 'Status: low', 'Status: none']);
  expect(labels(render(false))).toEqual(['Status: right']);
});

test('tapping an entry with a command runs it; an entry without one is not a button', () => {
  put('go', {command: {id: 'x.run', arguments: [1]}, ariaLabel: 'Go now'});
  put('plain');
  const tree = render(true);
  const go = tree.root.findByProps({accessibilityLabel: 'Go now'});
  expect(go.props.accessibilityRole).toBe('button');
  ReactTestRenderer.act(() => go.props.onPress());
  expect(invokeMainThread).toHaveBeenCalledWith('executeContributedCommand', {id: 'x.run', args: [1]});
  expect(tree.root.findByProps({accessibilityLabel: 'Status: plain'}).props.accessibilityRole).toBeUndefined();
});

test('a dispose event removes the entry', () => {
  put('a');
  const tree = render(true);
  ReactTestRenderer.act(() => handleStatusEvent({type: 'statusEntryDispose', id: 'a'}));
  expect(labels(tree)).toEqual([]);
});
