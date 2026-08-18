/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {PANEL_TABS, toggleTerminalPanel} from '../panelHost';

test('panel tabs are chrome labels only', () => {
  expect(PANEL_TABS).toEqual(['terminal', 'problems', 'output', 'debug']);
});

test('>_ toggles terminal sheet without a second overlay', () => {
  expect(toggleTerminalPanel(false, 'problems')).toEqual({open: true, tab: 'terminal'});
  expect(toggleTerminalPanel(true, 'terminal')).toEqual({open: false, tab: 'terminal'});
  expect(toggleTerminalPanel(true, 'output')).toEqual({open: true, tab: 'terminal'});
});
