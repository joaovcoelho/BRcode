/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// The vendor TS does not load under the RN Jest preset; ids stand in for the proxy identifiers.
jest.mock('../../../vendor/vscode/src/vs/workbench/api/common/extHost.protocol', () => ({
  ExtHostContext: {ExtHostTreeViews: 'trees', ExtHostCommands: 'commands', ExtHostExtensionService: 'service'},
}));

export {};

type Msg = {type: string; [key: string]: unknown};
type Handlers = Record<string, (...args: any[]) => unknown>;
const {treeViewHandlers, treeViewRequest, isTreeViewRequest} = require('../treeViews') as {
  treeViewHandlers: (emit: (msg: Msg) => void) => Handlers;
  treeViewRequest: (rpc: never, name: string, args: object) => Promise<unknown>;
  isTreeViewRequest: (name: string) => boolean;
};

function setup(children: unknown[] = []) {
  const emit = jest.fn();
  const calls: Array<[string, ...unknown[]]> = [];
  const proxies: Record<string, object> = {
    trees: {
      $getChildren: async (...a: unknown[]) => {
        calls.push(['$getChildren', ...a]);
        return children.length ? [[0, ...children]] : undefined;
      },
      $setVisible: (...a: unknown[]) => calls.push(['$setVisible', ...a]),
    },
    commands: {$executeContributedCommand: async (...a: unknown[]) => calls.push(['$executeContributedCommand', ...a])},
    service: {$activateByEvent: async (...a: unknown[]) => calls.push(['$activateByEvent', ...a])},
  };
  const rpc = {getProxy: (id: string) => proxies[id]} as never;
  return {emit, calls, rpc, handlers: treeViewHandlers(emit)};
}

test('register, refresh, message, title, badge and dispose emit events', async () => {
  const {emit, handlers} = setup();
  await handlers['MainThreadTreeViews.$registerTreeViewDataProvider']('a.tree', {});
  await handlers['MainThreadTreeViews.$refresh']('a.tree', undefined);
  handlers['MainThreadTreeViews.$setMessage']('a.tree', 'hello');
  handlers['MainThreadTreeViews.$setMessage']('a.tree', {value: 'md'});
  handlers['MainThreadTreeViews.$setTitle']('a.tree', 'Deps', 'd');
  handlers['MainThreadTreeViews.$setBadge']('a.tree', {value: 4, tooltip: 't'});
  handlers['MainThreadTreeViews.$setBadge']('a.tree', undefined);
  await handlers['MainThreadTreeViews.$reveal']('a.tree', undefined, {});
  await handlers['MainThreadTreeViews.$disposeTree']('a.tree');
  expect(emit.mock.calls.map(c => c[0])).toEqual([
    {type: 'treeViewProvider', viewId: 'a.tree'},
    {type: 'treeViewRefresh', viewId: 'a.tree'},
    {type: 'treeViewMessage', viewId: 'a.tree', message: 'hello'},
    {type: 'treeViewMessage', viewId: 'a.tree', message: 'md'},
    {type: 'treeViewTitle', viewId: 'a.tree', title: 'Deps', description: 'd'},
    {type: 'treeViewBadge', viewId: 'a.tree', badge: 4},
    {type: 'treeViewBadge', viewId: 'a.tree', badge: undefined},
    {type: 'treeViewDisposed', viewId: 'a.tree'},
  ]);
});

test('treeChildren maps the vendor items to plain rows and activates the view for the roots', async () => {
  const {calls, rpc, handlers} = setup([
    {handle: '0/0:a', label: {label: 'A'}, description: 'da', collapsibleState: 1, themeIcon: {id: 'folder'}},
    {handle: '0/0:b', label: {label: {value: 'B'}}, description: true, collapsibleState: 0, command: {id: 'x.open'}},
    {handle: '0/0:c', resourceUri: {path: '/w/file.txt'}, collapsibleState: 0},
  ]);
  await handlers['MainThreadTreeViews.$registerTreeViewDataProvider']('a.tree', {});
  const rows = await treeViewRequest(rpc, 'treeChildren', {viewId: 'a.tree'});
  expect(rows).toEqual([
    {handle: '0/0:a', label: 'A', description: 'da', collapsible: true, themeIcon: 'folder', hasCommand: false},
    {handle: '0/0:b', label: 'B', description: undefined, collapsible: false, themeIcon: undefined, hasCommand: true},
    {handle: '0/0:c', label: 'file.txt', description: undefined, collapsible: false, themeIcon: undefined, hasCommand: false},
  ]);
  expect(calls).toEqual([['$activateByEvent', 'onView:a.tree', 0], ['$getChildren', 'a.tree', undefined]]);
});

test('treeChildren of a node asks for its handle only and an empty answer gives no rows', async () => {
  const {calls, rpc} = setup();
  expect(await treeViewRequest(rpc, 'treeChildren', {viewId: 'a.tree', handle: 'h1'})).toEqual([]);
  expect(calls).toEqual([['$getChildren', 'a.tree', ['h1']]]);
});

test('treeChildren reports the error of a provider that threw', async () => {
  const {rpc, handlers} = setup();
  const trees = (rpc as unknown as {getProxy: (id: string) => {$getChildren: unknown}}).getProxy('trees');
  trees.$getChildren = async () => [{index: 0, message: 'boom'}];
  await handlers['MainThreadTreeViews.$registerTreeViewDataProvider']('a.tree', {});
  await expect(treeViewRequest(rpc, 'treeChildren', {viewId: 'a.tree', handle: 'h1'})).rejects.toThrow('boom');
});

test('treeItemClick runs the command of that item with its arguments; an item without one does nothing', async () => {
  const {calls, rpc, handlers} = setup([
    {handle: 'h', label: {label: 'A'}, collapsibleState: 0, command: {id: '__vsc1', arguments: ['x /1']}},
    {handle: 'plain', label: {label: 'P'}, collapsibleState: 0},
  ]);
  await handlers['MainThreadTreeViews.$registerTreeViewDataProvider']('a.tree', {});
  await treeViewRequest(rpc, 'treeChildren', {viewId: 'a.tree'});
  calls.length = 0;
  expect(await treeViewRequest(rpc, 'treeItemClick', {viewId: 'a.tree', handle: 'h'})).toBeNull();
  await treeViewRequest(rpc, 'treeItemClick', {viewId: 'a.tree', handle: 'plain'});
  expect(calls).toEqual([['$executeContributedCommand', '__vsc1', 'x /1']]);
});

test('a refresh forgets the commands of the old rows', async () => {
  const {calls, rpc, handlers} = setup([{handle: 'h', label: {label: 'A'}, collapsibleState: 0, command: {id: 'c'}}]);
  await handlers['MainThreadTreeViews.$registerTreeViewDataProvider']('a.tree', {});
  await treeViewRequest(rpc, 'treeChildren', {viewId: 'a.tree'});
  await handlers['MainThreadTreeViews.$refresh']('a.tree');
  calls.length = 0;
  await treeViewRequest(rpc, 'treeItemClick', {viewId: 'a.tree', handle: 'h'});
  expect(calls).toEqual([]);
});

test('treeSetVisible forwards the flag; bad args throw; only the three names are tree requests', async () => {
  const {calls, rpc} = setup();
  await treeViewRequest(rpc, 'treeSetVisible', {viewId: 'a.tree', visible: true});
  expect(calls).toEqual([['$setVisible', 'a.tree', true]]);
  await expect(treeViewRequest(rpc, 'treeChildren', {})).rejects.toThrow('viewId missing');
  expect(['treeChildren', 'treeItemClick', 'treeSetVisible', 'resolveWebviewView'].map(isTreeViewRequest)).toEqual([true, true, true, false]);
});
