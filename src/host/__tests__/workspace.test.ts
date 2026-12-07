/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bootServices, disposeServices, getServices} from '../../core';
import {toWorkspaceUri} from '../../core/files';
import {IWorkspaceContextService, registerWorkspace} from '../../core/workspace';
import {useWorkspaceStore} from '../../services/workspaceStore';

jest.mock('../../../specs/NativeBRCoreFS', () => ({
  __esModule: true,
  default: {
    getLastTreeUri: jest.fn(() => ''),
    hasPersistedPermission: jest.fn(() => false),
    posixRoot: jest.fn(() => '/data/user/0/com.brcode.app/files'),
    workspacePosixRoot: jest.fn(
      () => '/data/user/0/com.brcode.app/files/workspaces/0123456789abcdef',
    ),
  },
}));

import NativeBRCoreFS from '../../../specs/NativeBRCoreFS';
import {
  closeFolder,
  getWorkspaceIdentity,
  openFolder,
  relativeToWorkspace,
  resumeFolder,
  toDisplayPath,
  toFileUri,
} from '../workspace';

const GRANT =
  'content://com.android.externalstorage.documents/tree/primary%3AMyProject';
const CHILD = 'brcode-saf:/MyProject/src/app.ts';
const FILES = '/data/user/0/com.brcode.app/files';
const POSIX = `${FILES}/workspaces/0123456789abcdef`;

const fs = NativeBRCoreFS as unknown as {
  getLastTreeUri: jest.Mock;
  hasPersistedPermission: jest.Mock;
  posixRoot: jest.Mock;
  workspacePosixRoot: jest.Mock;
};

describe('G-URI', () => {
  beforeEach(async () => {
    await closeFolder();
    disposeServices();
    bootServices();
    registerWorkspace();
    useWorkspaceStore.getState().reset();
    fs.getLastTreeUri.mockReturnValue('');
    fs.hasPersistedPermission.mockReturnValue(false);
    fs.posixRoot.mockReturnValue(FILES);
    fs.workspacePosixRoot.mockReturnValue(POSIX);
  });

  afterEach(async () => {
    await closeFolder();
    disposeServices();
  });

  test('mocked open publishes one identity', async () => {
    const identity = await openFolder(GRANT);
    expect(identity.folders).toHaveLength(1);
    expect(identity.folders[0]).toEqual({
      uri: 'brcode-saf:/MyProject',
      name: 'MyProject',
      index: 0,
    });
    expect(identity.posixRoot.startsWith('file://')).toBe(true);
    expect(identity.posixRoot).toBe(`file://${POSIX}`);
    expect(identity.safTreeUri).toBe(GRANT);
    expect(identity.policy).toBe('mirror');
    expect(getWorkspaceIdentity()).toEqual(identity);
    expect(useWorkspaceStore.getState().identity).toEqual(identity);
    expect(getServices().get(IWorkspaceContextService).getWorkspace()?.folders).toHaveLength(
      1,
    );
    expect(identity).toEqual({
      id: identity.id,
      folders: [{uri: 'brcode-saf:/MyProject', name: 'MyProject', index: 0}],
      posixRoot: `file://${POSIX}`,
      safTreeUri: GRANT,
      policy: 'mirror',
    });
  });

  test('a nested tree URI names the workspace after its last segment (R4)', async () => {
    const tree =
      'content://com.android.externalstorage.documents/tree/primary%3ADownload%2Fdemo';
    const identity = await openFolder(tree);
    expect(identity.folders[0]).toEqual({uri: 'brcode-saf:/Download/demo', name: 'demo', index: 0});
    expect(toDisplayPath(`${tree}/document/primary%3ADownload%2Fdemo%2Fsrc%2Fa.ts`)).toBe(
      '/Download/demo/src/a.ts',
    );
    expect(toFileUri(`${tree}/document/primary%3ADownload%2Fdemo%2Fsrc%2Fa.ts`)).toBe(
      `file://${POSIX}/src/a.ts`,
    );
  });

  test('posixRoot is the per-workspace dir, never the shared filesDir', async () => {
    const identity = await openFolder(GRANT);
    expect(fs.workspacePosixRoot).toHaveBeenCalledWith(GRANT);
    expect(identity.posixRoot).toBe(`file://${POSIX}`);
    expect(identity.posixRoot).not.toBe(`file://${FILES}`);
    expect(identity.id).toBe('0123456789abcdef');
  });

  test('resume republishes the same id', async () => {
    const opened = await openFolder(GRANT);
    fs.getLastTreeUri.mockReturnValue(GRANT);
    fs.hasPersistedPermission.mockImplementation((uri: string) => uri === GRANT);
    await closeFolder();
    expect(getWorkspaceIdentity()).toBeNull();
    const resumed = await resumeFolder();
    expect(resumed?.id).toBe(opened.id);
    expect(resumed?.safTreeUri).toBe(GRANT);
    expect(resumed?.folders).toHaveLength(1);
  });

  test('cancel/empty does not publish', async () => {
    await expect(openFolder('')).rejects.toThrow('cancelled');
    expect(getWorkspaceIdentity()).toBeNull();
    expect(useWorkspaceStore.getState().identity).toBeNull();
    fs.getLastTreeUri.mockReturnValue('');
    await expect(resumeFolder()).resolves.toBeNull();
    expect(getWorkspaceIdentity()).toBeNull();
  });

  test('close clears identity', async () => {
    await openFolder(GRANT);
    await closeFolder();
    expect(getWorkspaceIdentity()).toBeNull();
    expect(useWorkspaceStore.getState().identity).toBeNull();
    expect(getServices().get(IWorkspaceContextService).getWorkspace()).toBeNull();
  });

  test('toDisplayPath is POSIX-looking', async () => {
    await openFolder(GRANT);
    expect(toDisplayPath(CHILD)).toBe('/MyProject/src/app.ts');
    expect(toDisplayPath(GRANT)).toBe('/MyProject');
    expect(toDisplayPath(`${GRANT}/document/primary%3AMyProject%2Fsrc%2Fapp.ts`)).toBe(
      '/MyProject/src/app.ts',
    );
    expect(toDisplayPath(CHILD).includes('content://')).toBe(false);
    expect(toFileUri(CHILD)).toBe(`file://${POSIX}/src/app.ts`);
  });

  test('relativeToWorkspace: SAF and file:// inside, null outside', async () => {
    const identity = await openFolder(GRANT);
    expect(relativeToWorkspace(identity, CHILD)).toBe('src/app.ts');
    expect(
      relativeToWorkspace(identity, `${GRANT}/document/primary%3AMyProject%2Fsrc%2Fapp.ts`),
    ).toBe('src/app.ts');
    expect(relativeToWorkspace(identity, `file://${POSIX}/src/app.ts`)).toBe('src/app.ts');
    expect(relativeToWorkspace(identity, 'brcode-saf:/Other/app.ts')).toBeNull();
    expect(relativeToWorkspace(identity, `file://${FILES}/other.ts`)).toBeNull();
    expect(relativeToWorkspace(identity, 'brcode-saf:/MyProject')).toBeNull();
  });

  test('a volume-root tree and a subfolder tree map file:// to a document id and back', async () => {
    const volume = 'content://com.android.externalstorage.documents/tree/1234-5678%3A';
    const sub = 'content://com.android.externalstorage.documents/tree/1234-5678%3Aproj';
    const identity = await openFolder(volume);
    expect(toWorkspaceUri(`file://${POSIX}/README.md`)).toBe(`${volume}/document/1234-5678%3AREADME.md`);
    expect(toWorkspaceUri(`file://${POSIX}/src/a.ts`)).toBe(`${volume}/document/1234-5678%3Asrc%2Fa.ts`);
    expect(toFileUri(`${volume}/document/1234-5678%3AREADME.md`)).toBe(`file://${POSIX}/README.md`);
    expect(toFileUri(`${volume}/document/1234-5678%3Asrc%2Fa.ts`)).toBe(`file://${POSIX}/src/a.ts`);
    expect(relativeToWorkspace(identity, `${volume}/document/1234-5678%3AREADME.md`)).toBe('README.md');
    expect(relativeToWorkspace(identity, `${volume}/document/1234-5678%3Asrc%2Fa.ts`)).toBe('src/a.ts');
    await openFolder(sub);
    expect(toWorkspaceUri(`file://${POSIX}/README.md`)).toBe(`${sub}/document/1234-5678%3Aproj%2FREADME.md`);
    expect(toFileUri(`${sub}/document/1234-5678%3Aproj%2FREADME.md`)).toBe(`file://${POSIX}/README.md`);
  });

  test('relativeToWorkspace rejects sibling-prefix roots', () => {
    const identity = {
      id: 'ab',
      folders: [{uri: 'brcode-saf:/ab', name: 'ab', index: 0}],
      posixRoot: `file://${FILES}/workspaces/ab`,
      safTreeUri: GRANT,
      policy: 'mirror' as const,
    };
    expect(relativeToWorkspace(identity, `file://${FILES}/workspaces/abc/x.ts`)).toBeNull();
    expect(relativeToWorkspace(identity, 'brcode-saf:/abc/x.ts')).toBeNull();
    expect(relativeToWorkspace(identity, `file://${FILES}/workspaces/ab/x.ts`)).toBe('x.ts');
  });
});
