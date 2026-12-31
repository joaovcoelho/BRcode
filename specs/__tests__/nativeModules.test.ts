/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

const FS_METHODS = [
  'openDocumentTree',
  'takePersistablePermission',
  'releasePersistablePermission',
  'hasPersistedPermission',
  'listChildren',
  'readFile',
  'writeFile',
  'createFile',
  'createDirectory',
  'renameEntry',
  'deleteEntry',
  'copyFile',
  'runCommand',
  'getLastTreeUri',
  'setLastTreeUri',
  'clearLastTreeUri',
  'posixRoot',
  'mirrorSync',
] as const;

jest.mock('../NativeBRCore', () => ({
  __esModule: true,
  default: {getArchitecture: jest.fn(() => 'arm64-v8a')},
}));

jest.mock('../NativeBRCoreFS', () => ({
  __esModule: true,
  default: Object.fromEntries(FS_METHODS.map(name => [name, jest.fn()])),
}));

jest.mock('../NativeBRCorePty', () => ({
  __esModule: true,
  default: {
    spawn: jest.fn(),
    write: jest.fn(),
    resize: jest.fn(),
    kill: jest.fn(),
    read: jest.fn(),
  },
}));

jest.mock('../NativeBRCoreProc', () => ({
  __esModule: true,
  default: {
    which: jest.fn(),
    execFile: jest.fn(),
    spawn: jest.fn(),
    write: jest.fn(),
    read: jest.fn(),
    kill: jest.fn(),
  },
}));

jest.mock('../NativeBRCoreApp', () => ({
  __esModule: true,
  default: {
    clipboard: jest.fn(),
    share: jest.fn(),
    openExternal: jest.fn(),
    appDirs: jest.fn(),
    installUpdate: jest.fn(),
    showKeyboard: jest.fn(),
    hideKeyboard: jest.fn(),
    inputKeyboards: jest.fn(),
    secretGet: jest.fn(),
    secretSet: jest.fn(),
    secretDelete: jest.fn(),
    secretKeys: jest.fn(),
    setAgentWork: jest.fn(),
    takeNotificationAction: jest.fn(),
    lastExit: jest.fn(),
  },
}));

import NativeBRCore from '../NativeBRCore';
import NativeBRCoreFS from '../NativeBRCoreFS';
import NativeBRCorePty from '../NativeBRCorePty';
import NativeBRCoreProc from '../NativeBRCoreProc';
import NativeBRCoreApp from '../NativeBRCoreApp';

function expectMethods(mod: Record<string, unknown>, names: readonly string[]) {
  for (const name of names) {
    expect(typeof mod[name]).toBe('function');
  }
}

describe('C-NATIVE TurboModule inventory (G-JSI)', () => {
  test('NativeBRCore exposes getArchitecture', () => {
    expectMethods(NativeBRCore as unknown as Record<string, unknown>, ['getArchitecture']);
  });

  test('NativeBRCoreFS exposes Wave 0 file methods plus mirror stubs', () => {
    expectMethods(NativeBRCoreFS as unknown as Record<string, unknown>, FS_METHODS);
  });

  test('NativeBRCorePty exposes PTY surface', () => {
    expectMethods(NativeBRCorePty as unknown as Record<string, unknown>, [
      'spawn',
      'write',
      'resize',
      'kill',
      'read',
    ]);
  });

  test('NativeBRCoreProc exposes which, execFile, and sidecar spawn', () => {
    expectMethods(NativeBRCoreProc as unknown as Record<string, unknown>, [
      'which',
      'execFile',
      'spawn',
      'write',
      'read',
      'kill',
    ]);
  });

  test('NativeBRCoreApp exposes clipboard, share, openExternal, appDirs, installUpdate, keyboard', () => {
    expectMethods(NativeBRCoreApp as unknown as Record<string, unknown>, [
      'clipboard',
      'share',
      'openExternal',
      'appDirs',
      'installUpdate',
      'showKeyboard',
      'hideKeyboard',
      'inputKeyboards',
      'secretGet',
      'secretSet',
      'secretDelete',
      'secretKeys',
      'setAgentWork',
      'takeNotificationAction',
      'lastExit',
    ]);
  });

  test('TurboModuleRegistry fails closed for unknown module names', () => {
    const {TurboModuleRegistry} = require('react-native');
    expect(() => TurboModuleRegistry.getEnforcing('NativeBRCoreFake')).toThrow();
  });
});
