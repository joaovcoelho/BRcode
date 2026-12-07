/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import ReactTestRenderer from 'react-test-renderer';
import {ExtTreeView} from '../ExtTreeView';

jest.mock('../../host/configuration', () => ({
  getConfiguration: () => undefined,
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

test('a nested extension tree row draws its L connector and the parent rail; a top-level row draws none', async () => {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    tree = ReactTestRenderer.create(<ExtTreeView viewId="deps" fallbackTitle="Deps" onBack={() => {}} />);
  });
  await ReactTestRenderer.act(async () => {
    tree.root.findAll(n => n.props.testID === 'tree-row-pkg' && typeof n.props.onPress === 'function')[0].props.onPress();
  });
  expect(guidesIn(tree, 'pkg', 'guide-tick')).toHaveLength(0);
  expect(guidesIn(tree, 'a', 'guide-tick')).toHaveLength(1);
  expect(guidesIn(tree, 'a', 'indent-guide')).toHaveLength(1);
  expect(guidesIn(tree, 'b', 'guide-tick')).toHaveLength(1);
});
