/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

jest.mock('../../host/app', () => ({haptic: jest.fn()}));
jest.mock('../../host/files', () => ({}));
jest.mock('../../host/workspace', () => ({}));

import type {FileEntryDTO} from '../../host/files';
import {transfer, type TransferInput} from '../shell/transfer';

const file = (uri: string): FileEntryDTO => ({uri, name: uri.split('/').pop()!, type: 'file'}) as FileEntryDTO;
const folder = (uri: string): FileEntryDTO => ({...file(uri), type: 'directory'}) as FileEntryDTO;

const a = file('/w/a.txt');
const src = folder('/w/src');
const dest = folder('/w/dest');

function setup(over: Partial<TransferInput>, selected: string | null = null) {
  const calls: unknown[][] = [];
  const log = <R>(op: string, result: (...args: string[]) => R) =>
    jest.fn((...args: any[]) => {
      calls.push([op, ...args]);
      return result(...args);
    });
  const ops = {
    list: log('list', (_dir) => Promise.resolve([] as FileEntryDTO[])),
    mkdir: log('mkdir', (parent, name) => Promise.resolve(folder(`${parent}/${name}`))),
    copy: log('copy', (_root, _uri, destDir, name) => Promise.resolve(file(`${destDir}/${name}`))),
    remove: log('remove', (_root, _uri) => Promise.resolve()),
    cancelAutoSave: log('cancelAutoSave', () => undefined),
    onMoved: log('onMoved', () => undefined),
    expand: log('expand', () => undefined),
    reload: log('reload', () => Promise.resolve()),
    status: log('status', () => undefined),
    error: log('error', () => undefined),
  };
  const input: TransferInput = {
    entry: a,
    dir: dest.uri,
    cut: true,
    workspaceUri: '/w',
    explorerRoot: '/w',
    selectedUri: () => selected,
    entries: [a, src, dest],
    childrenByUri: {[dest.uri]: []},
    ...over,
  };
  return {ops, calls, run: () => transfer(input, ops), names: () => calls.map((c) => c[0])};
}

test('cut moves a file: copy, remove, onMoved, expand, reload, status', async () => {
  const t = setup({});
  await expect(t.run()).resolves.toBe(true);
  expect(t.calls).toEqual([
    ['copy', '/w', a.uri, dest.uri, 'a.txt'],
    ['remove', '/w', a.uri],
    ['onMoved', a.uri, {uri: '/w/dest/a.txt', name: 'a.txt'}],
    ['expand', dest.uri],
    ['reload'],
    ['status', 'Moved a.txt'],
  ]);
});

test('copy into the same folder adds " copy" and removes nothing', async () => {
  const t = setup({cut: false, dir: '/w'});
  await expect(t.run()).resolves.toBe(true);
  expect(t.calls[0]).toEqual(['copy', '/w', a.uri, '/w', 'a copy.txt']);
  expect(t.names()).not.toContain('remove');
  expect(t.ops.status).toHaveBeenCalledWith('Copied a.txt as a copy.txt');
});

test('cut into the folder the file is already in does nothing', async () => {
  const t = setup({dir: '/w'});
  await expect(t.run()).resolves.toBe(false);
  expect(t.calls).toEqual([]);
});

test('no workspace does nothing', async () => {
  const t = setup({workspaceUri: null});
  await expect(t.run()).resolves.toBe(false);
  expect(t.calls).toEqual([]);
});

test.each([src.uri, '/w/src/child'])('a folder cannot move into %s', async (dir) => {
  const t = setup({entry: src, dir});
  await expect(t.run()).resolves.toBe(false);
  expect(t.calls).toEqual([['status', 'Cannot put src inside itself']]);
});

test('an uncached target folder that fails to list reports the error', async () => {
  const t = setup({childrenByUri: {}});
  t.ops.list.mockRejectedValueOnce(new Error('gone'));
  await expect(t.run()).resolves.toBe(false);
  expect(t.calls).toEqual([['error', 'gone']]);
});

test('a folder copy that fails halfway removes the partial target and keeps the source', async () => {
  const t = setup({entry: src});
  t.ops.list.mockResolvedValueOnce([folder('/w/src/sub'), file('/w/src/b.txt')]);
  t.ops.copy.mockRejectedValueOnce(new Error('disk full'));
  await expect(t.run()).resolves.toBe(false);
  expect(t.ops.remove.mock.calls).toEqual([['/w', '/w/dest/src']]);
  expect(t.names().slice(-3)).toEqual(['remove', 'reload', 'error']);
  expect(t.ops.error).toHaveBeenCalledWith('disk full');
  expect(t.ops.onMoved).not.toHaveBeenCalled();
});

test.each([a, src])('a failed remove after the copy of $name keeps the copy', async (entry) => {
  const t = setup({entry});
  t.ops.remove.mockRejectedValueOnce(new Error('denied'));
  await expect(t.run()).resolves.toBe(false);
  expect(t.ops.remove.mock.calls).toEqual([['/w', entry.uri]]);
  expect(t.ops.error).toHaveBeenCalledWith('denied');
  expect(t.ops.onMoved).not.toHaveBeenCalled();
});

test('moving the selected file cancels autosave before the copy', async () => {
  const t = setup({}, a.uri);
  await t.run();
  expect(t.names().slice(0, 2)).toEqual(['cancelAutoSave', 'copy']);
});

test('copying the selected file keeps autosave', async () => {
  const t = setup({cut: false}, a.uri);
  await t.run();
  expect(t.ops.cancelAutoSave).not.toHaveBeenCalled();
});
