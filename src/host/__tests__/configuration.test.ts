/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bootServices, disposeServices, getServices, ILogService} from '../../core';
import {posixConfigFs, registerConfiguration, type ConfigFs} from '../../core/configuration';
import {
  getConfiguration,
  storageGet,
  storageSet,
  toFontMessage,
  updateConfiguration,
  userSettingsUri,
  writeUserSettings,
} from '../configuration';

type NodeFs = {
  readFileSync(file: string, encoding: string): string;
  writeFileSync(file: string, contents: string, encoding: string): void;
  mkdirSync(dir: string, opts: {recursive: boolean}): void;
  mkdtempSync(prefix: string): string;
  rmSync(dir: string, opts: {recursive: boolean; force: boolean}): void;
  existsSync(file: string): boolean;
};

// ponytail: Node fs in Jest only; RN keeps the injected/memory adapter
const fs = require('fs') as NodeFs;
const os = require('os') as {tmpdir(): string};
const path = require('path') as {join(...parts: string[]): string};

function nodeFs(): ConfigFs {
  return {
    read(file) {
      try {
        return fs.readFileSync(file, 'utf8');
      } catch {
        return null;
      }
    },
    write(file, contents) {
      fs.writeFileSync(file, contents, 'utf8');
    },
    mkdir(dir) {
      fs.mkdirSync(dir, {recursive: true});
    },
  };
}

function tmpPaths() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'brcode-cfg-'));
  return {
    root,
    userDataPath: path.join(root, 'user'),
    posixRoot: path.join(root, 'ws'),
  };
}

describe('G-CFG', () => {
  let paths: ReturnType<typeof tmpPaths>;

  beforeEach(() => {
    bootServices();
    paths = tmpPaths();
    registerConfiguration({
      fs: nodeFs(),
      userDataPath: paths.userDataPath,
      posixRoot: `file://${paths.posixRoot}`,
    });
  });

  afterEach(() => {
    disposeServices();
    fs.rmSync(paths.root, {recursive: true, force: true});
  });

  test('getConfiguration editor.fontSize with no files is registry default', () => {
    expect(getConfiguration('editor.fontSize')).toBe(14);
    expect(getConfiguration('telemetry.telemetryLevel')).toBe('off');
  });

  test('settings page ids have VS Code defaults', () => {
    expect(getConfiguration('window.autoDetectColorScheme')).toBe(false);
    expect(getConfiguration('window.zoomLevel')).toBe(0);
    expect(getConfiguration('files.autoSave')).toBe('afterDelay');
    expect(getConfiguration('terminal.integrated.fontSize')).toBe(14);
    expect(getConfiguration('editor.tabSize')).toBe(4);
    expect(getConfiguration('editor.lineNumbers')).toBe('on');
    expect(getConfiguration('editor.minimap.enabled')).toBe(false);
  });

  test('userSettingsUri is the file the user scope writes', async () => {
    await updateConfiguration('editor.fontSize', 16, 'user');
    const file = path.join(paths.userDataPath, 'user-settings.json');
    expect(userSettingsUri()).toBe(`file://${file}`);
    expect(fs.existsSync(file)).toBe(true);
  });

  test('an update never replaces a settings file that does not parse', async () => {
    const file = path.join(paths.userDataPath, 'user-settings.json');
    fs.mkdirSync(paths.userDataPath, {recursive: true});
    fs.writeFileSync(file, '{"editor": {"fontSize": 20,', 'utf8');
    await expect(updateConfiguration('editor.tabSize', 2, 'user')).rejects.toThrow('settings.json has errors; not saved');
    expect(fs.readFileSync(file, 'utf8')).toBe('{"editor": {"fontSize": 20,');
    fs.writeFileSync(file, '[1]', 'utf8');
    await expect(updateConfiguration('editor.tabSize', 2, 'user')).rejects.toThrow('not saved');
    expect(fs.readFileSync(file, 'utf8')).toBe('[1]');
  });

  test('settings.json text that does not parse is refused and the file keeps its content', async () => {
    const file = path.join(paths.userDataPath, 'user-settings.json');
    await writeUserSettings('{"editor":{"tabSize":2}}');
    await expect(writeUserSettings('{"editor": ')).rejects.toThrow('settings.json has errors; not saved');
    await expect(writeUserSettings('// note\n{}')).rejects.toThrow('not saved');
    expect(fs.readFileSync(file, 'utf8')).toBe('{"editor":{"tabSize":2}}');
    await writeUserSettings('');
    expect(fs.readFileSync(file, 'utf8')).toBe('');
  });

  test('an undefined value removes the key', async () => {
    await updateConfiguration('editor.fontFamily', 'Fira Code', 'user');
    expect(getConfiguration('editor.fontFamily', 'user')).toBe('Fira Code');
    await updateConfiguration('editor.fontFamily', undefined, 'user');
    expect(getConfiguration('editor.fontFamily', 'user')).toBeNull();
    const file = path.join(paths.userDataPath, 'user-settings.json');
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({editor: {}});
  });

  test('a flat VS Code-style key is replaced by a write and removed by a reset', async () => {
    await writeUserSettings('{"editor.fontSize": 20}');
    await updateConfiguration('editor.fontSize', 14, 'user');
    expect(getConfiguration('editor.fontSize', 'user')).toBe(14);
    await updateConfiguration('editor.fontSize', undefined, 'user');
    const file = path.join(paths.userDataPath, 'user-settings.json');
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({editor: {}});
  });

  test('workspace update writes .brcode/settings.json and maps to font message', async () => {
    await updateConfiguration('editor.fontSize', 18, 'workspace');
    const file = path.join(paths.posixRoot, '.brcode', 'settings.json');
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({
      editor: {fontSize: 18},
    });
    expect(getConfiguration('editor.fontSize')).toBe(18);
    expect(getConfiguration('editor')).toMatchObject({fontSize: 18, tabSize: 4});
    expect(toFontMessage(getConfiguration('editor.fontSize') as number)).toEqual({
      type: 'font',
      size: 18,
    });
  });

  test('user scope writes user-settings.json and does not touch workspace', async () => {
    await updateConfiguration('editor.fontSize', 16, 'user');
    const userFile = path.join(paths.userDataPath, 'user-settings.json');
    expect(JSON.parse(fs.readFileSync(userFile, 'utf8'))).toEqual({
      editor: {fontSize: 16},
    });
    expect(fs.existsSync(path.join(paths.posixRoot, '.brcode', 'settings.json'))).toBe(
      false,
    );
    expect(getConfiguration('editor.fontSize', 'user')).toBe(16);
    expect(getConfiguration('editor.fontSize')).toBe(16);
  });

  test('malformed JSON fails closed to defaults', () => {
    const log = {
      trace: jest.fn(),
      debug: jest.fn(),
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };
    getServices().register(ILogService, log);
    const adapter = nodeFs();
    adapter.mkdir(paths.userDataPath);
    adapter.write(path.join(paths.userDataPath, 'user-settings.json'), '{not json');
    registerConfiguration({
      fs: adapter,
      userDataPath: paths.userDataPath,
      posixRoot: paths.posixRoot,
    });
    expect(getConfiguration('editor.fontSize')).toBe(14);
    expect(log.warn).toHaveBeenCalled();
  });

  test('storageSet app persists across service recreate', async () => {
    await storageSet('x', 1, 'app');
    expect(storageGet('x', 'app')).toBe(1);
    registerConfiguration({
      fs: nodeFs(),
      userDataPath: paths.userDataPath,
      posixRoot: paths.posixRoot,
    });
    expect(storageGet('x', 'app')).toBe(1);
  });

  test('editor.fontSize survives teardown and re-boot through the posix ConfigFs', async () => {
    // Async read/write, like NativeBRCoreFS.posixReadText / posixWriteTextAtomic.
    const io = {
      read: async (file: string) => nodeFs().read(file),
      write: async (file: string, text: string) => {
        fs.mkdirSync(require('path').dirname(file), {recursive: true});
        fs.writeFileSync(file, text, 'utf8');
      },
    };
    const files = [
      path.join(paths.userDataPath, 'user-settings.json'),
      path.join(paths.userDataPath, 'storage.json'),
    ];
    const init = {userDataPath: paths.userDataPath, posixRoot: paths.posixRoot};
    registerConfiguration({...init, fs: await posixConfigFs(io, files)});
    await updateConfiguration('editor.fontSize', 18, 'user');
    disposeServices();

    bootServices();
    registerConfiguration({...init, fs: await posixConfigFs(io, files)});
    expect(getConfiguration('editor.fontSize')).toBe(18);
  });
});
