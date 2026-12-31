/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

export {};

const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const {tagTitle, untagTitle, extensionIdOf, install} = require('../../../scripts/eh-caller.cjs') as {
  tagTitle: (id: string, title?: string) => string;
  untagTitle: (title?: string) => {extensionId?: string; title?: string};
  extensionIdOf: (file: string | undefined, dir: string) => string | undefined;
  install: (dir: string) => void;
};

function layout() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'eh-caller-')));
  const ext = path.join(dir, 'pub.name-1.0.0');
  fs.mkdirSync(path.join(ext, 'out'), {recursive: true});
  fs.writeFileSync(path.join(ext, 'package.json'), JSON.stringify({name: 'name', publisher: 'pub'}));
  return {dir, file: path.join(ext, 'out', 'a.js')};
}

test('the sidecar copy reads what the host script writes', () => {
  const {untagTitle: sidecarUntag} = require('../callerTag') as {untagTitle: (t?: string) => unknown};
  for (const title of [tagTitle('pub.name', 'Pick'), tagTitle('pub.name', undefined), 'Plain', undefined]) {
    expect(sidecarUntag(title)).toEqual(untagTitle(title));
  }
});

test('a tagged title round trips', () => {
  expect(untagTitle(tagTitle('pub.name', 'Pick one'))).toEqual({extensionId: 'pub.name', title: 'Pick one'});
});

test('an untagged title is unchanged', () => {
  expect(untagTitle('Plain')).toEqual({title: 'Plain'});
  expect(untagTitle(undefined)).toEqual({title: undefined});
});

test('an empty title after the tag becomes undefined', () => {
  expect(untagTitle(tagTitle('pub.name', undefined))).toEqual({extensionId: 'pub.name', title: undefined});
});

test('the extension id comes from the package.json above the file', () => {
  const {dir, file} = layout();
  expect(extensionIdOf(file, dir)).toBe('pub.name');
  expect(extensionIdOf(path.join(os.tmpdir(), 'other.js'), dir)).toBeUndefined();
});

test('install tags titles even when the vendor sets Module._load later', () => {
  const {dir, file} = layout();
  const saved = Object.getOwnPropertyDescriptor(Module, '_load')!;
  try {
    install(dir);
    const showQuickPick = jest.fn();
    const showInputBox = jest.fn();
    const api = {window: {showQuickPick, showInputBox}};
    Module._load = (request: string) => (request === 'vscode' ? api : undefined);
    const loaded = Module._load('vscode', {filename: file}, false);
    loaded.window.showQuickPick(['a'], {canPickMany: true, title: 'T'}, 'token');
    loaded.window.showInputBox();
    expect(showQuickPick).toHaveBeenCalledWith(['a'], {canPickMany: true, title: tagTitle('pub.name', 'T')}, 'token');
    expect(showInputBox).toHaveBeenCalledWith({title: tagTitle('pub.name', undefined)});
    expect(Module._load('vscode', {filename: path.join(os.tmpdir(), 'x.js')}, false)).toBe(api);
  } finally {
    Object.defineProperty(Module, '_load', saved);
  }
});

test('a createInputBox title set by the extension untags to that extension, and the extension reads its own title', () => {
  const {dir, file} = layout();
  const saved = Object.getOwnPropertyDescriptor(Module, '_load')!;
  try {
    install(dir);
    const sent: unknown[] = [];
    class Box {
      set title(value: string | undefined) {
        sent.push(value);
      }
    }
    const api = {window: {createInputBox: () => new Box(), createQuickPick: () => new Box()}};
    Module._load = (request: string) => (request === 'vscode' ? api : undefined);
    const box = Module._load('vscode', {filename: file}, false).window.createInputBox();
    expect(untagTitle(sent[0] as string)).toEqual({extensionId: 'pub.name', title: undefined});
    box.title = 'Create branch';
    expect(untagTitle(sent[1] as string)).toEqual({extensionId: 'pub.name', title: 'Create branch'});
    expect(box.title).toBe('Create branch');
    expect(Module._load('vscode', {filename: file}, false).window.createQuickPick()).toBeInstanceOf(Box);
  } finally {
    Object.defineProperty(Module, '_load', saved);
  }
});

test('a program of an extension that exits 126 is reported to the sidecar copy, one of another caller is not', async () => {
  const cp = require('child_process');
  const {watchPrograms, REPORT} = require('../../../scripts/eh-caller.cjs') as {watchPrograms: (dir: string) => void; REPORT: string};
  const {parseProgramReport} = require('../callerTag') as {parseProgramReport: (line: string) => unknown};
  const {dir, file} = layout();
  fs.writeFileSync(
    file,
    `const cp = require('child_process');
exports.run = code => cp.spawn(process.execPath, ['-e', 'process.stderr.write("brexec: x programs are not supported\\\\n"); process.exit(' + code + ')']);`,
  );
  const saved = cp.ChildProcess.prototype.spawn;
  const write = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
  const closed = (child: {once: (e: string, f: () => void) => void}) => new Promise<void>(resolve => child.once('close', () => resolve()));
  try {
    watchPrograms(dir);
    const run = require(file).run as (code: number) => never;
    await closed(run(126));
    await closed(run(3));
    await closed(cp.spawn(process.execPath, ['-e', 'process.exit(126)']));
    const lines = write.mock.calls.map(c => String(c[0]).trimEnd()).filter(l => l.startsWith(REPORT));
    expect(lines).toHaveLength(1);
    expect(parseProgramReport(lines[0])).toEqual({extensionId: 'pub.name', exitCode: 126, output: 'brexec: x programs are not supported\n', program: process.execPath, urls: []});
    expect(lines[0].length).toBeLessThan(8192);
  } finally {
    write.mockRestore();
    cp.ChildProcess.prototype.spawn = saved;
  }
});

test('a program the play edition blocked is reported', async () => {
  const cp = require('child_process');
  const {watchPrograms, REPORT} = require('../../../scripts/eh-caller.cjs') as {watchPrograms: (dir: string) => void; REPORT: string};
  const {parseProgramReport} = require('../callerTag') as {parseProgramReport: (line: string) => unknown};
  const {dir, file} = layout();
  fs.writeFileSync(file, `const cp = require('child_process');\nexports.run = () => cp.spawn('/brcode-native-blocked');`);
  const saved = cp.ChildProcess.prototype.spawn;
  cp.ChildProcess.prototype.spawn = function (this: {brcodeBlocked?: string}) {
    this.brcodeBlocked = '/x/agy';
    return saved.apply(this, arguments);
  };
  const write = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
  try {
    watchPrograms(dir);
    const child = (require(file).run as () => {once: (e: string, f: () => void) => void})();
    await new Promise<void>(resolve => child.once('error', () => resolve()));
    const lines = write.mock.calls.map(c => String(c[0]).trimEnd()).filter(l => l.startsWith(REPORT));
    expect(lines.map(l => parseProgramReport(l))).toEqual([expect.objectContaining({extensionId: 'pub.name', output: 'BRCODE_NATIVE_BLOCKED', program: '/x/agy'})]);
  } finally {
    write.mockRestore();
    cp.ChildProcess.prototype.spawn = saved;
  }
});

describe('the stderr tee of a watched program', () => {
  const MESSAGE = 'brexec: x programs are not supported';
  const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

  /** An extension file that spawns a child writing `prefix + MESSAGE` to stderr, then exiting 126 after 300 ms. */
  async function watched(prefixLength: number, body: (child: any) => Promise<void>) {
    const cp = require('child_process');
    const {watchPrograms, REPORT} = require('../../../scripts/eh-caller.cjs') as {watchPrograms: (dir: string) => void; REPORT: string};
    const {dir, file} = layout();
    fs.writeFileSync(
      file,
      `exports.run = () => require('child_process').spawn(process.execPath, ['-e', 'process.stderr.write("x".repeat(${prefixLength}) + "${MESSAGE}"); setTimeout(() => process.exit(126), 300)']);`,
    );
    const saved = cp.ChildProcess.prototype.spawn;
    const write = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      watchPrograms(dir);
      await body(require(file).run());
      return write.mock.calls.map(c => String(c[0]).trimEnd()).filter(l => l.startsWith(REPORT));
    } finally {
      write.mockRestore();
      cp.ChildProcess.prototype.spawn = saved;
    }
  }
  const closed = (child: {once: (e: string, f: () => void) => void}) => new Promise<void>(resolve => child.once('close', () => resolve()));

  test('an extension that attaches its stderr reader late still gets all the data, and the 126 report still fires', async () => {
    const {parseProgramReport} = require('../callerTag') as {parseProgramReport: (line: string) => {output: string} | undefined};
    let received = '';
    const lines = await watched(0, async child => {
      for (let i = 0; i < 200 && !child.stderr.readableLength; i++) {
        await sleep(5);
      }
      await sleep(20);
      child.stderr.on('data', (chunk: Buffer) => (received += chunk));
      await closed(child);
    });
    expect(received).toBe(MESSAGE);
    expect(lines).toHaveLength(1);
    expect(parseProgramReport(lines[0])?.output).toBe(MESSAGE);
  });

  test('the report output keeps the last 1024 characters, so the line stays under PIPE_BUF', async () => {
    const {parseProgramReport} = require('../callerTag') as {parseProgramReport: (line: string) => {output: string} | undefined};
    const lines = await watched(5000, child => {
      child.stderr.resume();
      return closed(child);
    });
    expect(lines).toHaveLength(1);
    const output = parseProgramReport(lines[0])!.output;
    expect(output).toHaveLength(1024);
    expect(output.endsWith(MESSAGE)).toBe(true);
    expect(Buffer.byteLength(lines[0]) + 1).toBeLessThan(4096);
  });
});
