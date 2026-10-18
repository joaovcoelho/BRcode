/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bootServices, disposeServices} from '../../core';
import {registerCommands} from '../../core/commands';
import {registerConfiguration} from '../../core/configuration';
import {registerWorkspace} from '../../core/workspace';
import {executeCommand, listCommands} from '../commands';
import {getConfiguration} from '../configuration';
import {closeFolder, openFolder} from '../workspace';
import {
  applyContributes,
  installExtension,
  listDisabledExtensionIds,
  listExtensions,
  registerExtensions,
  setEnablement,
  setVsixUnpack,
  contributedLanguage,
  contributedViews,
} from '../extensions';

jest.mock('../../../specs/NativeBRCoreFS', () => ({
  __esModule: true,
  default: {
    getLastTreeUri: jest.fn(() => ''),
    hasPersistedPermission: jest.fn(() => false),
    posixRoot: jest.fn(() => '/data/user/0/com.brcode.app/files'),
    workspacePosixRoot: jest.fn(() => '/data/user/0/com.brcode.app/files'),
  },
}));

jest.mock('../../../specs/NativeBRCoreApp', () => ({
  __esModule: true,
  default: {
    appDirs: jest.fn(() => ({
      appRoot: '/data/user/0/com.brcode.app/files',
      extensionsPath: '/data/user/0/com.brcode.app/files/extensions',
    })),
  },
}));

jest.mock('../../../specs/NativeBRCoreProc', () => ({
  __esModule: true,
  default: {
    which: jest.fn(async () => {
      throw new Error('not found');
    }),
    execFile: jest.fn(),
  },
}));

const GRANT = 'content://com.android.externalstorage.documents/tree/primary%3AProj';
const VSIX = 'file:///data/user/0/com.brcode.app/files/fixture.vsix';

const FIXTURE_PKG = {
  name: 'brcode.fixture',
  publisher: 'brcode',
  version: '1.0.0',
  displayName: 'Fixture',
  contributes: {
    commands: [{command: 'brcode.fixture.hello', title: 'Hello', category: 'Fixture'}],
    configuration: {
      properties: {
        'fixture.enable': {type: 'boolean', default: true},
      },
    },
    languages: [{id: 'fixture', extensions: ['.fixture']}],
    views: {explorer: [{id: 'fixture.view', name: 'Fixture View'}]},
    notebooks: [{type: 'ignored'}],
  },
};

describe('G-EXT', () => {
  beforeEach(async () => {
    await closeFolder();
    disposeServices();
    bootServices();
    registerWorkspace();
    registerCommands();
    registerConfiguration();
    registerExtensions();
    setVsixUnpack(async () => FIXTURE_PKG);
    await openFolder(GRANT);
  });

  afterEach(async () => {
    setVsixUnpack(undefined);
    await closeFolder();
    disposeServices();
  });

  test('installExtension returns C-EXT fields', async () => {
    const dto = await installExtension(VSIX);
    expect(dto).toEqual({
      id: 'brcode.fixture',
      version: '1.0.0',
      name: 'Fixture',
      enablement: 'enabled',
      location: 'file:///data/user/0/com.brcode.app/files/extensions/brcode.fixture-1.0.0',
    });
    expect(listExtensions()).toEqual([dto]);
  });

  test('bad vsix rejects and list stays empty', async () => {
    setVsixUnpack(async () => {
      throw new Error('corrupt vsix');
    });
    await expect(installExtension(VSIX)).rejects.toThrow('corrupt vsix');
    expect(listExtensions()).toEqual([]);
  });

  test('disable persists and is listed disabled', async () => {
    const dto = await installExtension(VSIX);
    await setEnablement(dto.id, 'disabled');
    expect(listExtensions()[0]?.enablement).toBe('disabled');
    expect(listDisabledExtensionIds()).toEqual(['brcode.fixture']);
  });

  test('installVSIX command installs when given a path', async () => {
    await expect(
      executeCommand('workbench.extensions.action.installVSIX', [VSIX]),
    ).resolves.toEqual({
      id: 'brcode.fixture',
      version: '1.0.0',
      name: 'Fixture',
      enablement: 'enabled',
      location: 'file:///data/user/0/com.brcode.app/files/extensions/brcode.fixture-1.0.0',
    });
    expect(listExtensions()).toHaveLength(1);
  });

  test('contributes commands config languages views; unknown kind ignored', async () => {
    await installExtension(VSIX);
    expect(listCommands().map(c => c.id)).toContain('brcode.fixture.hello');
    expect(listCommands()).toEqual(
      expect.arrayContaining([
        {id: 'brcode.fixture.hello', title: 'Hello', category: 'Fixture'},
      ]),
    );
    expect(getConfiguration('fixture.enable')).toBe(true);
    expect(contributedLanguage('note.fixture')).toBe('fixture');
    expect(contributedViews()).toEqual([{id: 'fixture.view', name: 'Fixture View'}]);
    applyContributes({contributes: {chat: {}}});
    await expect(executeCommand('brcode.fixture.hello')).resolves.toBeUndefined();
  });
});
