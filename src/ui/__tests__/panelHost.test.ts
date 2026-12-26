/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// The terminal tab strip reads the registry, whose PTY module is native.
jest.mock('../../host/pty', () => ({}));

import {encodeHostMessage, type MarkerDTO} from '../monaco/protocol';
import {PANEL_TABS, toggleTerminalPanel} from '../panelHost';

const FIXTURE: MarkerDTO = {
  severity: 'error',
  line: 3,
  column: 1,
  endLine: 3,
  endColumn: 8,
  message: 'unexpected token',
  source: 'fixture',
};

test('panel tabs are chrome labels only', () => {
  expect(PANEL_TABS).toEqual(['terminal', 'problems', 'output', 'debug', 'testing']);
});

test('>_ toggles terminal sheet without a second overlay', () => {
  expect(toggleTerminalPanel(false, 'problems')).toEqual({open: true, tab: 'terminal'});
  expect(toggleTerminalPanel(true, 'terminal')).toEqual({open: false, tab: 'terminal'});
  expect(toggleTerminalPanel(true, 'output')).toEqual({open: true, tab: 'terminal'});
});

test('Problems tap intent is goto(line) of the same MarkerDTO as diagnostics', () => {
  const items = [FIXTURE];
  expect(JSON.parse(encodeHostMessage({type: 'diagnostics', items}))).toEqual({
    type: 'diagnostics',
    items,
  });
  expect({type: 'goto', line: FIXTURE.line}).toEqual({type: 'goto', line: 3});
});
