/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {MENUBAR, menuGroups, type MenubarItem} from '../menubar';
import {placeTray} from '../DropTray';

const it_ = (group: string, order: number, command: string, title = command): MenubarItem => ({group, order, command, title});

test('groups sort by name, items by order then title; missing commands and empty groups drop out', () => {
  const items = [it_('6_close', 2, 'b'), it_('1_new', 1, 'a'), it_('6_close', 1, 'z'), it_('6_close', 1, 'y'), it_('4_save', 1, 'gone')];
  const rows = menuGroups(items, id => id !== 'gone');
  expect(rows.map(g => g.map(i => i.command))).toEqual([['a'], ['y', 'z', 'b']]);
});

test('menu bar order and ids follow VS Code', () => {
  expect(MENUBAR.map(m => m.title)).toEqual(['File', 'Edit', 'Selection', 'View', 'Go', 'Run', 'Terminal', 'Help']);
  const file = menuGroups(MENUBAR[0].items, () => true);
  expect(file[0][0].command).toBe('workbench.action.files.newFile');
  expect(file.map(g => g[0].group)).toEqual(['1_new', '4_save', '5_autosave', '5_brcode_file', '6_close', 'z_preferences']);
});

test('the tray sits under the button, right edges aligned, kept on screen', () => {
  const screen = {width: 400, height: 800};
  expect(placeTray({x: 300, y: 10, width: 36, height: 44}, 260, screen)).toEqual({left: 76, top: 54, maxHeight: 738});
  expect(placeTray({x: 0, y: 10, width: 36, height: 44}, 260, screen).left).toBe(8);
  expect(placeTray({x: 390, y: 10, width: 36, height: 44}, 260, screen).left).toBe(132);
  expect(placeTray({x: 300, y: 10, width: 36, height: 44}, 260, screen, 48).maxHeight).toBe(690);
});
