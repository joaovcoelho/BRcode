/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

export {};

const {EventEmitter} = require('events') as typeof import('events');
const fs = require('fs') as typeof import('fs');
const os = require('os') as typeof import('os');
const path = require('path') as typeof import('path');
const cp = require('child_process') as typeof import('child_process');

jest.mock('child_process', () => ({...jest.requireActual('child_process'), spawn: jest.fn()}));

type Handler = (...args: any[]) => Promise<any>;

function load(): (root: string, proxy: () => unknown, log: (text: string) => void, settings?: () => Record<string, unknown>) => Record<string, Handler> {
  let mod: any;
  jest.isolateModules(() => {
    mod = require('../search');
  });
  return mod.searchHandlers;
}

/** A child process that prints the given stdout in one chunk, then closes. */
function fakeRg(stdout: string) {
  const child: any = new EventEmitter();
  child.stdout = Object.assign(new EventEmitter(), {setEncoding: jest.fn()});
  child.kill = jest.fn();
  setImmediate(() => {
    child.stdout.emit('data', stdout);
    child.emit('close', 0);
  });
  return child;
}

function setup(stdout = '') {
  const spawn = cp.spawn as unknown as jest.Mock;
  spawn.mockReset().mockImplementation(() => fakeRg(stdout));
  const proxy = {$handleTextSearchResult: jest.fn()};
  const log = jest.fn();
  return {spawn, proxy, log, h: load()('/ws', () => proxy, log)};
}

const record = (type: string, data: unknown) => JSON.stringify({type, data});
const textRecords = [
  record('begin', {path: {text: '/ws/src/a.ts'}}),
  record('match', {path: {text: '/ws/src/a.ts'}, lines: {text: 'let foo = foo;\n'}, line_number: 3, submatches: [{match: {text: 'foo'}, start: 4, end: 7}, {match: {text: 'foo'}, start: 10, end: 13}]}),
  record('match', {path: {text: '/ws/src/a.ts'}, lines: {text: 'é foo\n'}, line_number: 9, submatches: [{match: {text: 'foo'}, start: 3, end: 6}]}),
  record('end', {path: {text: '/ws/src/a.ts'}}),
].join('\n') + '\n';

const pattern = {pattern: 'foo'};

describe('file search', () => {
  test('returns file uris and runs rg without a shell in the workspace folder', async () => {
    const {spawn, h} = setup('/ws/a.ts\n/ws/src/b.ts\n');
    const found = await h['MainThreadWorkspace.$startFileSearch'](null, {includePattern: '**/*.ts', excludePattern: [{pattern: '**/dist/**'}]});
    expect(found.map((u: {path: string}) => u.path)).toEqual(['/ws/a.ts', '/ws/src/b.ts']);
    expect(found[0]).toMatchObject({scheme: 'file', $mid: 1});
    const [cmd, args, opts] = spawn.mock.calls[0];
    expect(cmd).toBe('rg');
    expect(opts).toMatchObject({cwd: '/ws'});
    expect(opts.shell).toBeUndefined();
    expect(args).toEqual(expect.arrayContaining(['--files', '--hidden', '--glob=**/*.ts', '--glob=!**/dist/**', '--glob=!**/.git', '--glob=!**/node_modules']));
    expect(args[args.length - 1]).toBe('/ws');
  });

  test('stops and kills rg at maxResults', async () => {
    const child = fakeRg('/ws/1\n/ws/2\n/ws/3\n');
    const {spawn, h} = setup();
    spawn.mockImplementation(() => child);
    const found = await h['MainThreadWorkspace.$startFileSearch'](null, {maxResults: 2});
    expect(found).toHaveLength(2);
    expect(child.kill).toHaveBeenCalled();
  });

  test('ignore-file and exclude-setting options change the argv', async () => {
    const {spawn, h} = setup();
    await h['MainThreadWorkspace.$startFileSearch'](null, {disregardIgnoreFiles: true, disregardExcludeSettings: true, disregardSearchExcludeSettings: true, ignoreSymlinks: true, filePattern: '*.md'});
    const args: string[] = spawn.mock.calls[0][1];
    expect(args).toEqual(expect.arrayContaining(['--no-ignore', '--glob=*.md']));
    expect(args).not.toContain('--follow');
    expect(args).not.toContain('--glob=!**/.git');
    expect(args).not.toContain('--glob=!**/node_modules');
  });

  test('enabled files.exclude and search.exclude entries become globs, disabled ones do not', async () => {
    const {spawn} = setup();
    const h = load()('/ws', () => ({}), jest.fn(), () => ({files: {'**/dist': true, '**/.git': false}}));
    await h['MainThreadWorkspace.$startFileSearch'](null, {});
    const args: string[] = spawn.mock.calls[0][1];
    expect(args).toContain('--glob=!**/dist');
    expect(args).not.toContain('--glob=!**/.git');
  });

  test('a files.exclude entry with a when clause is skipped', async () => {
    const {spawn} = setup();
    const h = load()('/ws', () => ({}), jest.fn(), () => ({files: {'**/*.js': {when: '$(basename).ts'}}}));
    await h['MainThreadWorkspace.$startFileSearch'](null, {});
    const args: string[] = spawn.mock.calls[0][1];
    expect(args).not.toContain('--glob=!**/*.js');
  });

  test('disregardExcludeSettings drops the files.exclude globs', async () => {
    const {spawn} = setup();
    const h = load()('/ws', () => ({}), jest.fn(), () => ({files: {'**/dist': true}}));
    await h['MainThreadWorkspace.$startFileSearch'](null, {disregardExcludeSettings: true});
    const args: string[] = spawn.mock.calls[0][1];
    expect(args).not.toContain('--glob=!**/dist');
    expect(args).not.toContain('--glob=!**/.git');
  });

  test('a folder in a non-file scheme and an already cancelled token answer null without spawning', async () => {
    const {spawn, h} = setup();
    await expect(h['MainThreadWorkspace.$startFileSearch']({scheme: 'vscode-vfs', path: '/x'}, {})).resolves.toBeNull();
    await expect(h['MainThreadWorkspace.$startFileSearch'](null, {}, {isCancellationRequested: true})).resolves.toBeNull();
    expect(spawn).not.toHaveBeenCalled();
  });

  test('cancelling kills rg and answers null', async () => {
    const {spawn, h} = setup();
    const child: any = new EventEmitter();
    child.stdout = Object.assign(new EventEmitter(), {setEncoding: jest.fn()});
    child.kill = jest.fn(() => child.emit('close', null));
    spawn.mockImplementation(() => child);
    let cancel = () => {};
    const token = {isCancellationRequested: false, onCancellationRequested: (l: () => void) => ((cancel = l), {dispose: jest.fn()})};
    const pending = h['MainThreadWorkspace.$startFileSearch'](null, {}, token);
    token.isCancellationRequested = true;
    cancel();
    await expect(pending).resolves.toBeNull();
    expect(child.kill).toHaveBeenCalled();
  });

  test('a missing rg answers empty and logs once', async () => {
    const {spawn, log, h} = setup();
    spawn.mockImplementation(() => {
      const child: any = new EventEmitter();
      child.stdout = Object.assign(new EventEmitter(), {setEncoding: jest.fn()});
      setImmediate(() => child.emit('error', Object.assign(new Error('spawn rg ENOENT'), {code: 'ENOENT'})));
      return child;
    });
    await expect(h['MainThreadWorkspace.$startFileSearch'](null, {})).resolves.toEqual([]);
    await expect(h['MainThreadWorkspace.$startTextSearch'](pattern, null, {}, 1)).resolves.toEqual({limitHit: false});
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('ENOENT'));
  });
});

describe('text search', () => {
  test('streams each match with 0-based ranges in utf-16 columns and returns limitHit false', async () => {
    const {proxy, h} = setup(textRecords);
    const done = await h['MainThreadWorkspace.$startTextSearch'](pattern, null, {}, 7);
    expect(done).toEqual({limitHit: false});
    expect(proxy.$handleTextSearchResult).toHaveBeenCalledTimes(2);
    const [first, requestId] = proxy.$handleTextSearchResult.mock.calls[0];
    expect(requestId).toBe(7);
    expect(first.resource).toMatchObject({scheme: 'file', path: '/ws/src/a.ts'});
    expect(first.results).toEqual([
      {
        previewText: 'let foo = foo;\n',
        rangeLocations: [
          {source: {startLineNumber: 2, startColumn: 4, endLineNumber: 2, endColumn: 7}, preview: {startLineNumber: 0, startColumn: 4, endLineNumber: 0, endColumn: 7}},
          {source: {startLineNumber: 2, startColumn: 10, endLineNumber: 2, endColumn: 13}, preview: {startLineNumber: 0, startColumn: 10, endLineNumber: 0, endColumn: 13}},
        ],
      },
    ]);
    // "é" is two bytes in utf-8 and one utf-16 unit: byte offset 3 is column 2.
    expect(proxy.$handleTextSearchResult.mock.calls[1][0].results[0].rangeLocations[0].source).toEqual({startLineNumber: 8, startColumn: 2, endLineNumber: 8, endColumn: 5});
  });

  test('a plain pattern is fixed, case-insensitive and passed as one argument', async () => {
    const {spawn, h} = setup();
    await h['MainThreadWorkspace.$startTextSearch']({pattern: '-x (y'}, null, {}, 1);
    const args: string[] = spawn.mock.calls[0][1];
    expect(args).toEqual(expect.arrayContaining(['--json', '--regexp=-x (y', '--fixed-strings', '--ignore-case']));
    expect(args).not.toContain('--word-regexp');
  });

  test('regex, case, word and multiline flags map to rg flags', async () => {
    const {spawn, h} = setup();
    await h['MainThreadWorkspace.$startTextSearch']({pattern: 'a.b', isRegExp: true, isCaseSensitive: true, isWordMatch: true, isMultiline: true}, null, {includePattern: 'src/**'}, 1);
    const args: string[] = spawn.mock.calls[0][1];
    expect(args).toEqual(expect.arrayContaining(['--regexp=a.b', '--word-regexp', '--multiline', '--glob=src/**']));
    expect(args).not.toContain('--fixed-strings');
    expect(args).not.toContain('--ignore-case');
  });

  test('stops at maxResults, trims the last line to the limit and reports limitHit', async () => {
    const child = fakeRg(textRecords);
    const {spawn, proxy, h} = setup();
    spawn.mockImplementation(() => child);
    const done = await h['MainThreadWorkspace.$startTextSearch'](pattern, null, {maxResults: 3}, 1);
    expect(done).toEqual({limitHit: true});
    expect(proxy.$handleTextSearchResult).toHaveBeenCalledTimes(2);
    expect(child.kill).toHaveBeenCalled();
    spawn.mockImplementation(() => fakeRg(textRecords));
    const limited = await h['MainThreadWorkspace.$startTextSearch'](pattern, null, {maxResults: 1}, 1);
    expect(limited).toEqual({limitHit: true});
    expect(proxy.$handleTextSearchResult.mock.calls[2][0].results[0].rangeLocations).toHaveLength(1);
  });

  test('a folder argument becomes the search folder', async () => {
    const {spawn, h} = setup();
    await h['MainThreadWorkspace.$startTextSearch'](pattern, {scheme: 'file', path: '/ws/sub'}, {}, 1);
    expect(spawn.mock.calls[0][2]).toMatchObject({cwd: '/ws/sub'});
  });

  test('lines that are not json are skipped', async () => {
    const {proxy, h} = setup('garbage\n' + textRecords);
    await h['MainThreadWorkspace.$startTextSearch'](pattern, null, {}, 1);
    expect(proxy.$handleTextSearchResult).toHaveBeenCalledTimes(2);
  });
});

const realRg = (() => {
  try {
    return jest.requireActual('child_process').spawnSync('rg', ['--version']).status === 0;
  } catch {
    return false;
  }
})();

(realRg ? describe : describe.skip)('with the real rg', () => {
  let dir = '';
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brcode-search-'));
    fs.mkdirSync(path.join(dir, 'src'));
    fs.mkdirSync(path.join(dir, 'node_modules'));
    fs.writeFileSync(path.join(dir, 'src', 'a.ts'), 'one\nlet Needle = 1;\n');
    fs.writeFileSync(path.join(dir, 'b.md'), 'needle needle\n');
    fs.writeFileSync(path.join(dir, 'node_modules', 'c.ts'), 'needle\n');
  });
  afterAll(() => fs.rmSync(dir, {recursive: true, force: true}));
  beforeEach(() => (cp.spawn as unknown as jest.Mock).mockImplementation(jest.requireActual('child_process').spawn));

  test('finds files by glob and skips node_modules', async () => {
    const h = load()(dir, () => ({}), jest.fn());
    const found = await h['MainThreadWorkspace.$startFileSearch'](null, {includePattern: '**/*.ts'});
    expect(found.map((u: {path: string}) => path.relative(fs.realpathSync(dir), fs.realpathSync(u.path)))).toEqual(['src/a.ts']);
  });

  test('finds text with the position of the match', async () => {
    const proxy = {$handleTextSearchResult: jest.fn()};
    const h = load()(dir, () => proxy, jest.fn());
    const done = await h['MainThreadWorkspace.$startTextSearch']({pattern: 'needle'}, null, {includePattern: '**/*.ts'}, 4);
    expect(done).toEqual({limitHit: false});
    const [result] = proxy.$handleTextSearchResult.mock.calls[0];
    expect(result.resource.path).toMatch(/src\/a\.ts$/);
    expect(result.results[0].rangeLocations[0].source).toEqual({startLineNumber: 1, startColumn: 4, endLineNumber: 1, endColumn: 10});
  });
});
