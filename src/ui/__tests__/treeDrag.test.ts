/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {FileEntryDTO} from '../../host/files';
import {placeTray} from '../shell/DropTray';
import {dropTarget, isInside, movedUri, type RowRect} from '../shell/treeDrag';

const ROOT = 'file:///w';
const entry = (uri: string, type: 'file' | 'directory'): FileEntryDTO =>
  ({uri, name: uri.split('/').pop()!, type}) as FileEntryDTO;
const row = (uri: string, type: 'file' | 'directory', parentUri: string, y: number): RowRect => ({
  uri,
  entry: entry(uri, type),
  parentUri,
  y,
  height: 30,
});

// src/ (0-30), src/a.ts (30-60), lib/ (60-90)
const rows = [
  row(`${ROOT}/src`, 'directory', ROOT, 0),
  row(`${ROOT}/src/a.ts`, 'file', `${ROOT}/src`, 30),
  row(`${ROOT}/lib`, 'directory', ROOT, 60),
];

const LIST = {x: 0, y: 0, width: 300, height: 600};
const at = (y: number, dragged: FileEntryDTO, x = 10) => dropTarget(rows, x, y, LIST, dragged, ROOT);

describe('dropTarget', () => {
  const file = entry(`${ROOT}/b.ts`, 'file');

  test('a folder row is the folder; a file row is its folder; empty space is the root', () => {
    expect(at(70, file)).toEqual({dir: `${ROOT}/lib`, row: `${ROOT}/lib`});
    expect(at(45, file)).toEqual({dir: `${ROOT}/src`, row: `${ROOT}/src`});
    expect(at(500, file)).toEqual({dir: ROOT, row: null});
  });

  test('a finger outside the list cancels the drop', () => {
    expect(at(700, file)).toBeNull();
    expect(at(45, file, 400)).toBeNull();
  });

  test('a folder cannot drop into itself or below itself', () => {
    const src = entry(`${ROOT}/src`, 'directory');
    expect(at(10, src)).toBeNull();
    expect(at(45, src)).toBeNull();
    expect(at(70, src)).toEqual({dir: `${ROOT}/lib`, row: `${ROOT}/lib`});
  });
});

test('isInside matches the folder and its descendants only', () => {
  expect(isInside(`${ROOT}/src`, `${ROOT}/src`)).toBe(true);
  expect(isInside(`${ROOT}/src/x/y`, `${ROOT}/src`)).toBe(true);
  expect(isInside(`${ROOT}/srcx`, `${ROOT}/src`)).toBe(false);
});

test('placeTray grows upward when a row near the bottom has no room below', () => {
  const screen = {width: 400, height: 800};
  expect(placeTray({x: 0, y: 100, width: 400, height: 30}, 260, screen)).toMatchObject({top: 130});
  expect(placeTray({x: 0, y: 700, width: 400, height: 30}, 260, screen)).toMatchObject({bottom: 100});
});

test('movedUri follows a moved folder for paths and SAF-encoded uris', () => {
  expect(movedUri(`${ROOT}/src/a.ts`, `${ROOT}/src`, `${ROOT}/lib/src`)).toBe(`${ROOT}/lib/src/a.ts`);
  expect(movedUri(`${ROOT}/src`, `${ROOT}/src`, `${ROOT}/lib/src`)).toBe(`${ROOT}/lib/src`);
  expect(movedUri('content://t/document/w%2Fsrc%2Fa.ts', 'content://t/document/w%2Fsrc', 'content://t/document/w%2Flib%2Fsrc')).toBe(
    'content://t/document/w%2Flib%2Fsrc%2Fa.ts',
  );
  expect(movedUri(`${ROOT}/srcx/a.ts`, `${ROOT}/src`, `${ROOT}/lib/src`)).toBeNull();
});
