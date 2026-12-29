/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import ReactTestRenderer from 'react-test-renderer';

jest.mock('../../host/files', () => ({
  FileError: class FileError extends Error {
    code: string;
    constructor(c: string, message: string) {
      super(message);
      this.code = c;
    }
  },
  list: jest.fn(),
}));
jest.mock('../../host/mirror', () => ({getMirrorStatus: () => ({}), subscribeMirror: () => () => {}}));
jest.mock('../../host/workspace', () => ({getWorkspaceIdentity: jest.fn(), relativeToWorkspace: (_id: unknown, uri: string) => uri.replace('root/', '')}));
jest.mock('../../core/search', () => ({filesExcluded: () => (path: string) => /(^|\/)\.git$/.test(path)}));

import {FileError, list} from '../../host/files';
import {getWorkspaceIdentity} from '../../host/workspace';
import {useWorkspaceStore} from '../../services/workspaceStore';
import {useExplorer} from '../shell/useExplorer';

const file = (uri: string) => ({uri, name: uri, type: 'file'} as never);
const dir = (uri: string) => ({uri, name: uri, type: 'directory'} as never);
let disk: Record<string, unknown[]>;
let renderer: ReactTestRenderer.ReactTestRenderer;

beforeEach(() => {
  disk = {root: [dir('root/d')], 'root/d': [file('root/d/a')]};
  jest.mocked(getWorkspaceIdentity).mockReturnValue({safTreeUri: 'root'} as never);
  jest.mocked(list).mockImplementation(async (uri: string) => disk[uri] as never);
  useWorkspaceStore.getState().reset();
});
afterEach(() => ReactTestRenderer.act(() => renderer.unmount()));

function mount() {
  const setError = jest.fn();
  let api!: ReturnType<typeof useExplorer>;
  function Probe() {
    api = useExplorer('root', setError);
    return null;
  }
  ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(<Probe />);
  });
  const run = (fn: () => unknown) =>
    ReactTestRenderer.act(async () => {
      await fn();
    });
  return {setError, api: () => api, run};
}

test('reloadTree keeps expanded folders expanded and reloads them', async () => {
  const h = mount();
  await h.run(() => h.api().refresh());
  await h.run(() => h.api().onOpenDir(dir('root/d')));
  disk['root/d'] = [file('root/d/b')];
  await h.run(() => h.api().reloadTree());
  expect(useWorkspaceStore.getState().expanded['root/d']).toBe(true);
  expect(h.api().childrenByUri['root/d']).toEqual([file('root/d/b')]);
});

test('what files.exclude hides is not in the tree', async () => {
  disk = {root: [dir('root/.git'), dir('root/d')], 'root/d': [dir('root/d/.git'), file('root/d/a')]};
  const h = mount();
  await h.run(() => h.api().refresh());
  await h.run(() => h.api().onOpenDir(dir('root/d')));
  expect(h.api().entries).toEqual([dir('root/d')]);
  expect(h.api().childrenByUri['root/d']).toEqual([file('root/d/a')]);
});

test('a folder read before opens before its new list arrives, then shows that list', async () => {
  const h = mount();
  await h.run(() => h.api().onOpenDir(dir('root/d')));
  const before = h.api().childrenByUri['root/d'];
  await h.run(() => h.api().onOpenDir(dir('root/d')));
  expect(useWorkspaceStore.getState().expanded['root/d']).toBeFalsy();
  let arrive!: (kids: never) => void;
  jest.mocked(list).mockReturnValueOnce(new Promise(resolve => (arrive = resolve as never)));
  await h.run(() => void h.api().onOpenDir(dir('root/d')));
  expect(useWorkspaceStore.getState().expanded['root/d']).toBe(true);
  expect(h.api().childrenByUri['root/d']).toBe(before);
  await h.run(() => arrive([file('root/d/a'), file('root/d/new')] as never));
  expect(h.api().childrenByUri['root/d']).toEqual([file('root/d/a'), file('root/d/new')]);
});

test('a folder closed again before its new list arrives stays closed', async () => {
  const h = mount();
  await h.run(() => h.api().onOpenDir(dir('root/d')));
  await h.run(() => h.api().onOpenDir(dir('root/d')));
  let arrive!: (kids: never) => void;
  jest.mocked(list).mockReturnValueOnce(new Promise(resolve => (arrive = resolve as never)));
  await h.run(() => void h.api().onOpenDir(dir('root/d')));
  await h.run(() => h.api().onOpenDir(dir('root/d')));
  await h.run(() => arrive([file('root/d/a')] as never));
  expect(useWorkspaceStore.getState().expanded['root/d']).toBeFalsy();
});

test('a folder read before stays open with its rows when its new list fails', async () => {
  const h = mount();
  await h.run(() => h.api().onOpenDir(dir('root/d')));
  await h.run(() => h.api().onOpenDir(dir('root/d')));
  jest.mocked(list).mockRejectedValueOnce(new FileError('PERM', 'denied'));
  await h.run(() => h.api().onOpenDir(dir('root/d')));
  expect(h.setError).toHaveBeenLastCalledWith('PERM: denied');
  expect(useWorkspaceStore.getState().expanded['root/d']).toBe(true);
  expect(h.api().childrenByUri['root/d']).toEqual([file('root/d/a')]);
});

test('refresh with a new workspace replaces entries', async () => {
  const h = mount();
  await h.run(() => h.api().refresh());
  expect(h.api().entries).toEqual([dir('root/d')]);
  jest.mocked(getWorkspaceIdentity).mockReturnValue({safTreeUri: 'other'} as never);
  disk.other = [file('other/x')];
  await h.run(() => h.api().refresh('other'));
  expect(h.api().entries).toEqual([file('other/x')]);
});

test('resetExplorer clears entries, children and the selected folder', async () => {
  const h = mount();
  await h.run(() => h.api().refresh());
  await h.run(() => h.api().onOpenDir(dir('root/d')));
  await h.run(() => h.api().resetExplorer());
  expect(h.api().entries).toEqual([]);
  expect(h.api().childrenByUri).toEqual({});
  expect(h.api().selectedDirUri).toBeNull();
});

test('a folder that fails to list reports the file error', async () => {
  const h = mount();
  jest.mocked(list).mockRejectedValue(new FileError('PERM', 'denied'));
  await h.run(() => h.api().onOpenDir(dir('root/d')));
  expect(h.setError).toHaveBeenCalledWith('PERM: denied');
  expect(useWorkspaceStore.getState().expanded['root/d']).toBeFalsy();
});
