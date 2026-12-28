/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import {ExtTreeView} from '../ExtTreeView';

let mockSetting: string | undefined;
jest.mock('../../host/configuration', () => ({
  getConfiguration: (key: string) => (key === 'workbench.tree.renderIndentGuides' ? mockSetting : undefined),
  onConfigurationChange: () => () => {},
}));
jest.mock('../../../specs/NativeBRCoreFS', () => ({__esModule: true, default: {}}));
jest.mock('../../host/extTreeViews', () => ({
  clickTreeItem: jest.fn(async () => {}),
  getTreeView: () => ({title: 'Deps', refreshes: 0}),
  loadTreeChildren: jest.fn(async (_view: string, handle?: string) =>
    handle === 'pkg' ? [{handle: 'a', label: 'a', collapsible: false}, {handle: 'b', label: 'b', collapsible: false}] : [
      {handle: 'pkg', label: 'pkg', collapsible: true},
      {handle: 'other', label: 'other', collapsible: false},
    ],
  ),
  setTreeVisible: jest.fn(),
  subscribeTreeViews: () => () => {},
}));

const guidesIn = (tree: ReactTestRenderer.ReactTestRenderer, handle: string, testID: string) =>
  tree.root
    .findAll(n => n.props.testID === `tree-row-${handle}` && typeof n.type === 'string')[0]
    .findAll(n => typeof n.type === 'string' && n.props.testID === testID);

const line = (tree: ReactTestRenderer.ReactTestRenderer, handle: string) =>
  guidesIn(tree, handle, 'indent-guide').map(n => StyleSheet.flatten(n.props.style));

async function openGroup() {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    tree = ReactTestRenderer.create(<ExtTreeView viewId="deps" fallbackTitle="Deps" onBack={() => {}} />);
  });
  const tap = (handle: string) =>
    ReactTestRenderer.act(async () => {
      tree.root.findAll(n => n.props.testID === `tree-row-${handle}` && typeof n.props.onPress === 'function')[0].props.onPress();
    });
  await tap('pkg');
  return {tree, tap};
}

afterEach(() => {
  mockSetting = undefined;
});

test('US1-AC3: every row of an open group has one full height line, and none has a horizontal stroke', async () => {
  const {tree} = await openGroup();
  for (const handle of ['a', 'b']) {
    expect(line(tree, handle)).toEqual([expect.objectContaining({top: 0, bottom: 0, width: 1})]);
  }
  expect(line(tree, 'pkg')).toEqual([]);
  expect(tree.root.findAll(n => n.props.testID === 'guide-tick')).toEqual([]);
});

test('US1-AC10: an item outside the group keeps the empty arrow space, so its label lines up with the group and it has no line', async () => {
  const {tree} = await openGroup();
  const row = (handle: string) => tree.root.findAll(n => n.props.testID === `tree-row-${handle}` && typeof n.type === 'string')[0];
  const flat = (n: ReactTestRenderer.ReactTestInstance) => StyleSheet.flatten(n.props.style);
  /** Left padding plus the 16 dp of the arrow or of the empty space before the label. */
  const spaceBefore = (handle: string) => row(handle).findAll(n => typeof n.type === 'string' && flat(n)?.width === 16).length;
  expect([flat(row('pkg')).paddingLeft, flat(row('other')).paddingLeft, flat(row('a')).paddingLeft]).toEqual([12, 12, 20]);
  expect([spaceBefore('other'), spaceBefore('a')]).toEqual([1, 1]);
  expect([line(tree, 'other').length, line(tree, 'a').length]).toEqual([0, 1]);
});

test('the group of the row tapped last has the bright line, and a top-level row leaves none bright', async () => {
  const {tree, tap} = await openGroup();
  await tap('b');
  expect(line(tree, 'a')[0].opacity).toBe(1);
  await tap('other');
  expect(line(tree, 'a')[0].opacity).toBe(0.4);
});

test('FR-3: "none" hides the lines of extension trees too', async () => {
  mockSetting = 'none';
  const {tree} = await openGroup();
  expect(line(tree, 'a')).toEqual([]);
});
