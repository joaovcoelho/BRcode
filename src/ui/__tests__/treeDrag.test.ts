/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {FileEntryDTO} from '../../host/files';
import {placeTray} from '../shell/DropTray';
import {dropTarget, isInside, type RowRect} from '../shell/treeDrag';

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

describe('dropTarget', () => {
  const file = entry(`${ROOT}/b.ts`, 'file');

  test('a folder row is the folder; a file row is its folder; empty space is the root', () => {
    expect(dropTarget(rows, 70, file, ROOT)).toEqual({dir: `${ROOT}/lib`, row: `${ROOT}/lib`});
    expect(dropTarget(rows, 45, file, ROOT)).toEqual({dir: `${ROOT}/src`, row: `${ROOT}/src`});
    expect(dropTarget(rows, 500, file, ROOT)).toEqual({dir: ROOT, row: null});
  });

  test('a folder cannot drop into itself or below itself', () => {
    const src = entry(`${ROOT}/src`, 'directory');
    expect(dropTarget(rows, 10, src, ROOT)).toBeNull();
    expect(dropTarget(rows, 45, src, ROOT)).toBeNull();
    expect(dropTarget(rows, 70, src, ROOT)).toEqual({dir: `${ROOT}/lib`, row: `${ROOT}/lib`});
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
