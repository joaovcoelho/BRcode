/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { bootServices, disposeServices, getServices } from '../../core';
import { FileError, IFileService, registerFiles } from '../../core/files';
import { memoryFs, registerConfiguration } from '../../core/configuration';
import { registerWorkspace } from '../../core/workspace';
import { registerWorkingCopy } from '../../core/workingCopy';
import { closeFolder, openFolder } from '../workspace';
import { isDirty, isUntitled, markDirty, openUntitled, saveActive } from '../workingCopy';
import { registerMirror } from '../mirror';
import { memoryMirror } from './fixtures/memoryMirror';

const GRANT = 'content://com.android.externalstorage.documents/tree/primary%3AProj';
const POSIX = '/data/user/0/com.brcode.app/files';
const NOTE = `${GRANT}/document/primary%3AProj%2Fnote.md`;

jest.mock('../../../specs/NativeBRCoreFS', () => ({
  __esModule: true,
  default: {
    getLastTreeUri: jest.fn(() => ''),
    hasPersistedPermission: jest.fn(() => false),
    posixRoot: jest.fn(() => '/data/user/0/com.brcode.app/files'),
    workspacePosixRoot: jest.fn(() => '/data/user/0/com.brcode.app/files'),
  },
}));

function fakeSaf() {
  const files = new Map<string, string>([[NOTE, 'hello']]);
  const dirs = new Map<string, Array<{ name: string; uri: string; isDirectory: boolean }>>([
    [GRANT, [{ name: 'note.md', uri: NOTE, isDirectory: false }]],
  ]);
  return {
    listChildren: async (_tree: string, dir: string) => dirs.get(dir) ?? [],
    readFile: async (_tree: string, fileUri: string) => {
      const text = files.get(fileUri);
      if (text == null) {
        throw new Error('missing');
      }
      return text;
    },
    writeFile: async (_tree: string, fileUri: string, contents: string) => {
      files.set(fileUri, contents);
    },
    createFile: async (_t: string, dir: string, name: string) => {
      const uri = `${dir}/document/${name}`;
      files.set(uri, '');
      const kids = dirs.get(dir) ?? [];
      kids.push({ name, uri, isDirectory: false });
      dirs.set(dir, kids);
      return { name, uri, isDirectory: false };
    },
    deleteEntry: async (_t: string, uri: string) => {
      files.delete(uri);
    },
  };
}

describe('working copy', () => {
  beforeEach(async () => {
    await closeFolder();
    disposeServices();
    bootServices();
    registerWorkspace();
    const mem = memoryMirror();
    mem.root(GRANT);
    mem.root(POSIX);
    registerMirror(mem.fs);
    registerFiles({ saf: fakeSaf(), posix: mem.posix });
    registerWorkingCopy();
    await openFolder(GRANT);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await closeFolder();
    disposeServices();
  });

  test('dirty then save calls write with WriteRequestDTO', async () => {
    const uri = `file://${POSIX}/a.txt`;
    const spy = jest.spyOn(getServices().get(IFileService), 'write');
    markDirty(uri, true);
    expect(isDirty(uri)).toBe(true);
    await expect(saveActive({ uri, text: 'hello' })).resolves.toEqual({ ok: true });
    expect(spy).toHaveBeenCalledWith({ uri, text: 'hello', encoding: 'utf8' });
    expect(isDirty(uri)).toBe(false);
  });

  test('failed write stays dirty', async () => {
    const uri = `file://${POSIX}/a.txt`;
    jest
      .spyOn(getServices().get(IFileService), 'write')
      .mockRejectedValue(new FileError('IO', 'flush failed', uri));
    markDirty(uri, true);
    await expect(saveActive({ uri, text: 'nope' })).rejects.toMatchObject({ code: 'IO' });
    expect(isDirty(uri)).toBe(true);
  });

  test('untitled: uri scheme skips write', async () => {
    const spy = jest.spyOn(getServices().get(IFileService), 'write');
    const buf = openUntitled();
    expect(isUntitled(buf.uri)).toBe(true);
    expect(buf.uri.startsWith('untitled:')).toBe(true);
    expect(buf.uri).toMatch(/^untitled:Untitled-\d+$/);
    markDirty(buf.uri, true);
    await expect(saveActive({ uri: buf.uri, text: 'draft' })).resolves.toEqual({
      ok: false,
      untitled: true,
    });
    expect(spy).not.toHaveBeenCalled();
    expect(isDirty(buf.uri)).toBe(true);
  });

  test('save in folder B of a file from folder A is refused before any write (#19)', async () => {
    const spy = jest.spyOn(getServices().get(IFileService), 'write');
    await openFolder('content://com.android.externalstorage.documents/tree/primary%3AOther');
    markDirty(NOTE, true);
    await expect(saveActive({ uri: NOTE, text: 'from A' })).rejects.toThrow(/outside the workspace/);
    expect(spy).not.toHaveBeenCalled();
    expect(isDirty(NOTE)).toBe(true);
  });

  test('a file:// uri outside posixRoot is refused before any write and stays dirty', async () => {
    const spy = jest.spyOn(getServices().get(IFileService), 'write');
    const outside = 'file:///data/user/0/com.brcode.app/cache/a.txt';
    markDirty(outside, true);
    await expect(saveActive({ uri: outside, text: 'x' })).rejects.toThrow(/outside the workspace/);
    expect(spy).not.toHaveBeenCalled();
    expect(isDirty(outside)).toBe(true);
  });

  test('the user settings file saves through the configuration, never the file service', async () => {
    const files = new Map<string, string>();
    registerConfiguration({ fs: memoryFs(files), userDataPath: '/data/user', posixRoot: '' });
    const spy = jest.spyOn(getServices().get(IFileService), 'write');
    const uri = 'file:///data/user/user-settings.json';
    markDirty(uri, true);
    await expect(saveActive({ uri, text: '{"editor":{"tabSize":2}}' })).resolves.toEqual({ ok: true });
    expect(files.get('/data/user/user-settings.json')).toBe('{"editor":{"tabSize":2}}');
    expect(spy).not.toHaveBeenCalled();
    expect(isDirty(uri)).toBe(false);
  });

  test('malformed settings text is refused, the file keeps its content and the tab stays dirty', async () => {
    const files = new Map<string, string>([['/data/user/user-settings.json', '{"editor":{"tabSize":2}}']]);
    registerConfiguration({ fs: memoryFs(files), userDataPath: '/data/user', posixRoot: '' });
    const uri = 'file:///data/user/user-settings.json';
    markDirty(uri, true);
    await expect(saveActive({ uri, text: '{"editor":' })).rejects.toThrow('settings.json has errors; not saved');
    expect(files.get('/data/user/user-settings.json')).toBe('{"editor":{"tabSize":2}}');
    expect(isDirty(uri)).toBe(true);
  });

  test('a SAF file inside the open folder still saves through the mirror', async () => {
    const spy = jest.spyOn(getServices().get(IFileService), 'write');
    await expect(saveActive({ uri: NOTE, text: 'edited' })).resolves.toEqual({ ok: true });
    expect(spy).toHaveBeenCalledWith({ uri: `file://${POSIX}/note.md`, text: 'edited', encoding: 'utf8' });
  });
});
