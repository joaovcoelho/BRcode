/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

jest.mock('../../../vendor/vscode/src/vs/editor/browser/services/bulkEditService', () => ({
  ResourceTextEdit: {is: (e: any) => e && 'textEdit' in e},
  ResourceFileEdit: {is: (e: any) => e && ('newResource' in e || 'oldResource' in e)},
}));

const {BulkEditAdapter, applyTextEdits} = require('../bulkEdits') as {
  BulkEditAdapter: new (ask: any, root: string, diskChanged: (uri: string, text: string) => void, log: (text: string) => void, mirrored?: (uri: string) => string | undefined) => {
    apply(edits: {edits: unknown[]} | unknown[]): Promise<{ariaSummary: string; isApplied: boolean}>;
  };
  applyTextEdits: (text: string, edits: {range: any; text: string}[]) => string;
};

const uri = (file: string) => ({scheme: 'file', fsPath: file, toString: () => `file://${file}`});
const textEdit = (file: string, line: number, startColumn: number, endColumn: number, text: string) => ({
  resource: uri(file),
  textEdit: {range: {startLineNumber: line, startColumn, endLineNumber: line, endColumn}, text},
});
const range = (startLine: number, startColumn: number, endLine: number, endColumn: number) => ({startLine, startColumn, endLine, endColumn});

let root: string;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'brbulk-')));
});
afterEach(() => fs.rmSync(root, {recursive: true, force: true}));

function setup(answer: unknown, mirrored?: (uri: string) => string | undefined) {
  const ask = jest.fn(async () => answer);
  const diskChanged = jest.fn();
  const log = jest.fn();
  return {ask, diskChanged, log, service: new BulkEditAdapter(ask, root, diskChanged, log, mirrored)};
}

describe('applyTextEdits', () => {
  test('edits apply bottom-up so every range keeps its meaning', () => {
    const edits = [{range: range(1, 1, 1, 2), text: 'AA'}, {range: range(3, 2, 3, 3), text: ''}, {range: range(2, 1, 2, 1), text: '> '}];
    expect(applyTextEdits('a\nb\ncde', edits)).toBe('AA\n> b\nce');
  });

  test('inserts at one position keep their order, CRLF stays, columns past the line end clamp', () => {
    expect(applyTextEdits('a\r\nb', [{range: range(1, 2, 1, 2), text: '1'}, {range: range(1, 2, 1, 2), text: '2'}])).toBe('a12\r\nb');
    expect(applyTextEdits('ab\ncd', [{range: range(1, 9, 1, 9), text: '!'}])).toBe('ab!\ncd');
  });
});

describe('bulk edit service', () => {
  test('a file the app has open is edited by the app and not on disk', async () => {
    const file = path.join(root, 'a.txt');
    fs.writeFileSync(file, 'hello');
    const {service, ask, diskChanged} = setup(true);
    await expect(service.apply({edits: [textEdit(file, 1, 1, 2, 'J'), textEdit(file, 1, 5, 6, 'y')]})).resolves.toEqual({ariaSummary: '', isApplied: true});
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask).toHaveBeenCalledWith('applyEdits', {uri: `file://${file}`, edits: [{range: range(1, 1, 1, 2), text: 'J'}, {range: range(1, 5, 1, 6), text: 'y'}]}, 10_000);
    expect(fs.readFileSync(file, 'utf8')).toBe('hello');
    expect(diskChanged).not.toHaveBeenCalled();
  });

  test('a mirrored file the app edits is updated in the mirror at once', async () => {
    const file = path.join(root, 'a.txt');
    const {service, diskChanged} = setup(true, () => 'hello');
    await service.apply({edits: [textEdit(file, 1, 1, 2, 'J')]});
    expect(diskChanged).toHaveBeenCalledWith(`file://${file}`, 'Jello');
  });

  test('a file the app does not have open is edited on disk and the mirror is told', async () => {
    const file = path.join(root, 'a.txt');
    fs.writeFileSync(file, 'hello\nworld');
    const {service, diskChanged} = setup(false);
    await expect(service.apply([textEdit(file, 1, 1, 2, 'J'), textEdit(file, 2, 1, 2, 'W')])).resolves.toMatchObject({isApplied: true});
    expect(fs.readFileSync(file, 'utf8')).toBe('Jello\nWorld');
    expect(diskChanged).toHaveBeenCalledWith(`file://${file}`, 'Jello\nWorld');
  });

  test('a file created by the same edit can be filled by a text edit after it', async () => {
    const file = path.join(root, 'sub', 'new.txt');
    const {service} = setup(false);
    const contents = Promise.resolve({buffer: Buffer.from('abc')});
    await expect(service.apply({edits: [{newResource: uri(file), options: {contents}}, textEdit(file, 1, 4, 4, 'd')]})).resolves.toMatchObject({isApplied: true});
    expect(fs.readFileSync(file, 'utf8')).toBe('abcd');
  });

  test('rename and delete work inside the folder', async () => {
    const from = path.join(root, 'a.txt');
    const to = path.join(root, 'b.txt');
    fs.writeFileSync(from, 'x');
    const {service} = setup(false);
    await expect(service.apply({edits: [{oldResource: uri(from), newResource: uri(to)}]})).resolves.toMatchObject({isApplied: true});
    expect(fs.existsSync(from)).toBe(false);
    await expect(service.apply({edits: [{oldResource: uri(to)}]})).resolves.toMatchObject({isApplied: true});
    expect(fs.existsSync(to)).toBe(false);
  });

  test('a rename that leaves the folder is refused and nothing moves', async () => {
    const from = path.join(root, 'a.txt');
    const outside = path.join(os.tmpdir(), 'brbulk-outside.txt');
    fs.writeFileSync(from, 'x');
    const {service, log} = setup(false);
    await expect(service.apply({edits: [{oldResource: uri(from), newResource: uri(outside)}]})).resolves.toEqual({ariaSummary: '', isApplied: false});
    expect(fs.existsSync(from)).toBe(true);
    expect(fs.existsSync(outside)).toBe(false);
    expect(log).toHaveBeenCalledWith('workspace edit failed: brbulk-outside.txt is outside the workspace folder');
  });

  test('a create over an existing file fails unless the edit says overwrite or ignore', async () => {
    const file = path.join(root, 'a.txt');
    fs.writeFileSync(file, 'old');
    const {service} = setup(false);
    await expect(service.apply({edits: [{newResource: uri(file)}]})).resolves.toMatchObject({isApplied: false});
    await expect(service.apply({edits: [{newResource: uri(file), options: {ignoreIfExists: true}}]})).resolves.toMatchObject({isApplied: true});
    expect(fs.readFileSync(file, 'utf8')).toBe('old');
    await expect(service.apply({edits: [{newResource: uri(file), options: {overwrite: true}}]})).resolves.toMatchObject({isApplied: true});
    expect(fs.readFileSync(file, 'utf8')).toBe('');
  });
});
