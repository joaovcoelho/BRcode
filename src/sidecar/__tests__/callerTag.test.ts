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
