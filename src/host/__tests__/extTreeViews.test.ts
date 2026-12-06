/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

jest.mock('../extHost', () => ({invokeMainThread: jest.fn(async () => null)}));

import {
  clickTreeItem,
  getTreeView,
  handleTreeViewEvent,
  listTreeViews,
  loadTreeChildren,
  resetTreeViews,
  setTreeVisible,
  subscribeTreeViews,
} from '../extTreeViews';

const {invokeMainThread} = jest.requireMock('../extHost') as {invokeMainThread: jest.Mock};

beforeEach(() => {
  resetTreeViews();
  jest.clearAllMocks();
});

test('a provider event registers the view and a dispose event removes it', () => {
  const listener = jest.fn();
  const off = subscribeTreeViews(listener);
  handleTreeViewEvent({type: 'treeViewProvider', viewId: 'a.tree'});
  expect(listTreeViews()).toEqual(['a.tree']);
  expect(getTreeView('a.tree')).toEqual({viewId: 'a.tree', refreshes: 0});
  handleTreeViewEvent({type: 'treeViewDisposed', viewId: 'a.tree'});
  expect(listTreeViews()).toEqual([]);
  expect(listener).toHaveBeenCalledTimes(2);
  off();
});

test('refresh, message, title and badge events update the view', () => {
  handleTreeViewEvent({type: 'treeViewProvider', viewId: 'a.tree'});
  handleTreeViewEvent({type: 'treeViewRefresh', viewId: 'a.tree'});
  handleTreeViewEvent({type: 'treeViewMessage', viewId: 'a.tree', message: 'empty'});
  handleTreeViewEvent({type: 'treeViewTitle', viewId: 'a.tree', title: 'Deps', description: 'x'});
  handleTreeViewEvent({type: 'treeViewBadge', viewId: 'a.tree', badge: 3});
  expect(getTreeView('a.tree')).toEqual({viewId: 'a.tree', refreshes: 1, message: 'empty', title: 'Deps', description: 'x', badge: 3});
  handleTreeViewEvent({type: 'treeViewBadge', viewId: 'a.tree'});
  expect(getTreeView('a.tree')?.badge).toBeUndefined();
});

test('events for an unknown view are ignored', () => {
  const listener = jest.fn();
  subscribeTreeViews(listener);
  handleTreeViewEvent({type: 'treeViewRefresh', viewId: 'nope'});
  expect(listener).not.toHaveBeenCalled();
});

test('requests go to the sidecar and a missing answer gives no rows', async () => {
  invokeMainThread.mockResolvedValueOnce([{handle: 'h', label: 'L', collapsible: false, hasCommand: false}]);
  await expect(loadTreeChildren('a.tree', 'p')).resolves.toEqual([{handle: 'h', label: 'L', collapsible: false, hasCommand: false}]);
  expect(invokeMainThread).toHaveBeenCalledWith('treeChildren', {viewId: 'a.tree', handle: 'p'});
  invokeMainThread.mockResolvedValueOnce(undefined);
  await expect(loadTreeChildren('a.tree')).resolves.toEqual([]);
  await clickTreeItem('a.tree', 'h');
  expect(invokeMainThread).toHaveBeenCalledWith('treeItemClick', {viewId: 'a.tree', handle: 'h'});
  setTreeVisible('a.tree', true);
  expect(invokeMainThread).toHaveBeenCalledWith('treeSetVisible', {viewId: 'a.tree', visible: true});
});
