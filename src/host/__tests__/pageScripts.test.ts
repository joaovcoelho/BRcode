/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {allowPageScripts, allowedPages, hasScripts, onPageScripts, pageAddress, pageOf, pageScripts, revokePageScripts} from '../pageScripts';

const mockStore: Record<string, unknown> = {};
const mockTrusted = new Set<string>();
jest.mock('../configuration', () => ({
  storageGet: (key: string, scope: string) => mockStore[`${scope}:${key}`] ?? null,
  storageSet: async (key: string, value: unknown, scope: string) => {
    mockStore[`${scope}:${key}`] = JSON.parse(JSON.stringify(value));
  },
}));
jest.mock('../workspace', () => ({toFileUri: (uri: string) => uri, getWorkspaceIdentity: () => ({posixRoot: 'file:///data/my%20ws', folders: [{name: 'my ws'}]})}));
jest.mock('../extHost', () => ({isWorkspaceTrusted: (root: string) => mockTrusted.has(root)}));

const A = {root: '/data/a', project: 'A', file: 'report.html'};

beforeEach(() => {
  Object.keys(mockStore).forEach(key => delete mockStore[key]);
  mockTrusted.clear();
  mockTrusted.add('/data/a').add('/data/b');
});

test('US3-AC9: a yes is for one file of one folder, and is kept in the app', async () => {
  expect(pageScripts(A.root, A.file)).toBe('off');
  await allowPageScripts(A);
  expect(pageScripts(A.root, A.file)).toBe('allowed');
  expect(pageScripts(A.root, 'copy.html')).toBe('off');
  expect(pageScripts('/data/b', A.file)).toBe('off');
  expect(Object.keys(mockStore)).toEqual(['app:html.scripts']);
  expect(pageScripts(A.root, 'constructor')).toBe('off');
  expect(pageScripts('constructor', A.file)).toBe('restricted');
});

test('US3-AC8: a folder in restricted mode runs nothing, and its yes is kept', async () => {
  await allowPageScripts(A);
  mockTrusted.delete(A.root);
  expect(pageScripts(A.root, A.file)).toBe('restricted');
  expect(pageAddress(A.root, A.file)).toBeNull();
  mockTrusted.add(A.root);
  expect(pageScripts(A.root, A.file)).toBe('allowed');
});

test('US3-AC7: a revoked page leaves the list and never gets its address back', async () => {
  const changes = jest.fn();
  const off = onPageScripts(changes);
  await allowPageScripts(A);
  await allowPageScripts({...A, file: 'dash/index.html'});
  const address = pageAddress(A.root, A.file);
  expect(address).toMatch(/^p[0-9a-f]{32}\.brcode\.invalid$/);
  expect(address).not.toBe(pageAddress(A.root, 'dash/index.html'));
  await revokePageScripts(A);
  expect(allowedPages()).toEqual([{...A, file: 'dash/index.html'}]);
  await allowPageScripts(A);
  expect(pageAddress(A.root, A.file)).not.toBe(address);
  await revokePageScripts(A);
  await revokePageScripts({...A, file: 'dash/index.html'});
  expect(allowedPages()).toEqual([]);
  expect(changes).toHaveBeenCalledTimes(6);
  off();
});

test('a page is asked about only when it has something to run', () => {
  expect(['<script>x</script>', '<SCRIPT src=a.js>', '<b onclick = "x()">', '<a href="javascript:x()">', '<iframe src=a.html>'].every(hasScripts)).toBe(true);
  expect(['<h1>Notes</h1>', '<p>one = two</p>', '<b class="once">', ''].some(hasScripts)).toBe(false);
});

test('a page is a file of the opened folder, named as the folder\'s trust is', () => {
  expect(pageOf('file:///data/my%20ws/dash/a b.html')).toEqual({root: 'file:///data/my%20ws', project: 'my ws', file: 'dash/a b.html'});
  expect([pageOf('file:///data/my%20ws2/a.html'), pageOf('file:///data/x.html')]).toEqual([null, null]);
});
