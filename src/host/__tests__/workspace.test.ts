/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bootServices, disposeServices, getServices} from '../../core';
import {IWorkspaceContextService, registerWorkspace} from '../../core/workspace';
import {useWorkspaceStore} from '../../services/workspaceStore';

jest.mock('../../../specs/NativeBRCoreFS', () => ({
  __esModule: true,
  default: {
    getLastTreeUri: jest.fn(() => ''),
    hasPersistedPermission: jest.fn(() => false),
    posixRoot: jest.fn(() => '/data/user/0/com.brcode.app/files'),
  },
}));

import NativeBRCoreFS from '../../../specs/NativeBRCoreFS';
import {
  closeFolder,
  getWorkspaceIdentity,
  openFolder,
  resumeFolder,
  toDisplayPath,
  toFileUri,
} from '../workspace';

const GRANT =
  'content://com.android.externalstorage.documents/tree/primary%3AMyProject';
const CHILD = 'brcode-saf:/MyProject/src/app.ts';
const POSIX = '/data/user/0/com.brcode.app/files';

const fs = NativeBRCoreFS as unknown as {
  getLastTreeUri: jest.Mock;
  hasPersistedPermission: jest.Mock;
  posixRoot: jest.Mock;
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
    fs.posixRoot.mockReturnValue(POSIX);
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
      posixRoot: 'file:///data/user/0/com.brcode.app/files',
      safTreeUri: GRANT,
      policy: 'mirror',
    });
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
});
