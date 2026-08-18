/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bootServices, disposeServices} from '../../core';
import {registerMarkers} from '../../core/markers';
import {encodeHostMessage} from '../../ui/monaco/protocol';
import {clearMarkers, listMarkers, markersAvailable, setMarkers} from '../markers';

const FIXTURE = {
  severity: 'error' as const,
  line: 3,
  column: 1,
  endLine: 3,
  endColumn: 8,
  message: 'unexpected token',
  source: 'fixture',
};

describe('markers', () => {
  beforeEach(() => {
    disposeServices();
    bootServices();
    registerMarkers();
  });

  afterEach(() => {
    disposeServices();
  });

  test('fixture set is MarkerDTO[] equal to C-EDITOR diagnostics', () => {
    setMarkers('file:///a.ts', [FIXTURE]);
    const items = listMarkers();
    expect(items).toEqual([FIXTURE]);
    expect(JSON.parse(encodeHostMessage({type: 'diagnostics', items}))).toEqual({
      type: 'diagnostics',
      items: [FIXTURE],
    });
  });

  test('empty service is []', () => {
    expect(listMarkers()).toEqual([]);
    expect(markersAvailable()).toBe(true);
  });

  test('clear removes markers', () => {
    setMarkers('file:///a.ts', [FIXTURE]);
    clearMarkers();
    expect(listMarkers()).toEqual([]);
  });

  test('missing service is unavailable empty', () => {
    disposeServices();
    expect(markersAvailable()).toBe(false);
    expect(listMarkers()).toEqual([]);
  });
});
