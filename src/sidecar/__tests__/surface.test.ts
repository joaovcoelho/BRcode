/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

import * as fs from 'fs';
import * as path from 'path';

const {PROTOCOL, surfaceOf} = require('../../../scripts/vscode-surface') as {
  PROTOCOL: string;
  surfaceOf: (file: string, read?: (file: string) => string) => Record<string, Record<string, string>>;
};

const FIXTURE: Record<string, string> = {
  '/p/protocol.ts': `
import { IDisposable } from './lifecycle.js';
import { ISaveDelegate } from './save.js';
interface ILocal { $local(): Array<number>; }
export interface MainThreadFooShape extends IDisposable, ISaveDelegate, ILocal {
  $none(): void;
  $list(): Promise<string[]>;
  $flag(): boolean;
  $uri(uri: UriComponents): Promise<UriComponents>;
  $uriOptional(uri?: UriComponents | null): UriComponents;
  $create(options?: { content?: string }): Promise<UriComponents>;
  $maybe(): Promise<UriComponents | undefined>;
  $ro(): readonly string[];
  $num(): number;
}
export interface MainThreadBarShape2 { $go(): Promise<void>; }
export const MainContext = {
  MainThreadFoo: createProxyIdentifier<MainThreadFooShape>('MainThreadFoo'),
  MainThreadBar: createProxyIdentifier<MainThreadBarShape2>('MainThreadBar'),
};
export const ExtHostContext = {
  ExtHostFoo: createProxyIdentifier<ExtHostFooShape>('ExtHostFoo'),
};
`,
  '/p/lifecycle.ts': 'export interface IDisposable { dispose(): void; }',
  '/p/save.ts': 'export interface ISaveDelegate { $trySave(uri: UriComponents): Promise<boolean>; }',
};

test('each MainContext method maps to the empty value of its declared return type', () => {
  expect(surfaceOf('/p/protocol.ts', file => FIXTURE[file])).toEqual({
    MainThreadFoo: {
      $none: 'undefined',
      $list: 'Promise<array>',
      $flag: 'false',
      $uri: 'Promise<uriArg0>',
      $uriOptional: 'uriArg0',
      $create: 'Promise<undefined>',
      $maybe: 'Promise<undefined>',
      $ro: 'array',
      $num: 'undefined',
      $trySave: 'Promise<false>',
      $local: 'array',
    },
    MainThreadBar: {$go: 'Promise<undefined>'},
  });
});

test('every handler answers a method the vendor protocol still has, under its wire name', () => {
  const committed = JSON.parse(fs.readFileSync(path.join(__dirname, '../surface.json'), 'utf8'));
  const dir = path.join(__dirname, '..');
  const source = fs.readdirSync(dir).filter(f => f.endsWith('.ts')).map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  const handlers = [...source.matchAll(/^ +'(MainThread\w+)\.(\$\w+)':/gm)];
  expect(handlers.length).toBeGreaterThan(50);
  expect(handlers.filter(([, sid, method]) => !committed[sid]?.[method]).map(h => h[0].trim())).toEqual([]);
});

test('the committed table is the surface of the vendor pin', () => {
  const committed = JSON.parse(fs.readFileSync(path.join(__dirname, '../surface.json'), 'utf8'));
  expect(Object.keys(committed).every(sid => sid.startsWith('MainThread'))).toBe(true);
  // Regenerate with node scripts/vscode-surface.js after a vendor bump.
  if (fs.existsSync(PROTOCOL)) {
    expect(surfaceOf(PROTOCOL)).toEqual(committed);
  } else if (process.env.CI) {
    throw new Error(`${PROTOCOL} is absent: the drift check needs the vendor submodule`);
  } else {
    console.warn(`surface drift check skipped: ${PROTOCOL} is absent`);
  }
  // Echoing the argument would fake a created document or a finished sign-in.
  expect(committed.MainThreadDocuments.$tryCreateDocument).toBe('Promise<undefined>');
  // The vendor sid of MainContext.MainThreadNotebookDocuments ends in Shape.
  expect(committed.MainThreadNotebookDocumentsShape.$tryCreateNotebook).toBe('Promise<undefined>');
  expect(committed.MainThreadAuthentication.$waitForUriHandler).toBe('Promise<undefined>');
});

test('an interface or base it cannot resolve is warned about', () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const files: Record<string, string> = {
    '/q/protocol.ts': `
import { IGone } from './gone.js';
export interface MainThreadQShape extends IGone, IMissing { $a(): void; }
export const MainContext = {
  MainThreadQ: createProxyIdentifier<MainThreadQShape>('MainThreadQ'),
  MainThreadR: createProxyIdentifier<MainThreadRShape>('MainThreadR'),
};
`,
  };
  expect(surfaceOf('/q/protocol.ts', file => {
    if (!(file in files)) {
      throw new Error('ENOENT');
    }
    return files[file];
  })).toEqual({MainThreadQ: {$a: 'undefined'}, MainThreadR: {}});
  expect(warn.mock.calls.map(c => c[0])).toEqual([
    'vscode-surface: cannot resolve IGone from /q/protocol.ts',
    'vscode-surface: cannot resolve IMissing from /q/protocol.ts',
    'vscode-surface: cannot resolve MainThreadRShape from /q/protocol.ts',
  ]);
  warn.mockRestore();
});

test('every context BRcode does not provide is in the committed table', () => {
  const {NOT_PROVIDED} = require('../mainThread') as {NOT_PROVIDED: Set<string>};
  const committed = JSON.parse(fs.readFileSync(path.join(__dirname, '../surface.json'), 'utf8'));
  expect([...NOT_PROVIDED].filter(sid => !(sid in committed))).toEqual([]);
});

test('the $tryCreateDocument fallback does not hand its options back as a document uri', async () => {
  // require, not import: tsc excludes src/sidecar/*.ts, which pull in vendor sources.
  const {createActors} = require('../mainThread') as {
    createActors: (ctx: Record<string, unknown>) => (sid: string) => Record<string, (...args: unknown[]) => unknown>;
  };
  const docs = createActors({log: () => {}, onActivated: () => {}, commands: new Set(), inventory: new Map()})('MainThreadDocuments');
  await expect(docs.$tryCreateDocument({language: 'python', content: 'x'})).resolves.toBeUndefined();
});
