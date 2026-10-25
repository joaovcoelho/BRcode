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
      $maybe: 'Promise<undefined>',
      $ro: 'array',
      $num: 'undefined',
      $trySave: 'Promise<false>',
      $local: 'array',
    },
    MainThreadBar: {$go: 'Promise<undefined>'},
  });
});

test('the committed table covers the 87 MainThread contexts of the vendor pin', () => {
  const committed = JSON.parse(fs.readFileSync(path.join(__dirname, '../surface.json'), 'utf8'));
  expect(Object.keys(committed)).toHaveLength(87);
  expect(Object.keys(committed).every(sid => sid.startsWith('MainThread'))).toBe(true);
  // Regenerate with node scripts/vscode-surface.js after a vendor bump.
  if (fs.existsSync(PROTOCOL)) {
    expect(surfaceOf(PROTOCOL)).toEqual(committed);
  }
});
