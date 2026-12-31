/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

/**
 * VS Code's menu bar (MenuId.Menubar*Menu): the same command ids, groups and order, limited to the commands
 * BRcode has. Ids prefixed `brcode.` have no VS Code menu entry; they keep BRcode's own file actions reachable.
 */
export type MenubarItem = {command: string; title: string; group: string; order: number};
export type MenubarMenu = {id: string; title: string; items: MenubarItem[]};

const item = (group: string, order: number, command: string, title: string): MenubarItem => ({command, title, group, order});

export const MENUBAR: MenubarMenu[] = [
  {
    id: 'file',
    title: 'File',
    items: [
      item('1_new', 1, 'workbench.action.files.newFile', 'New Text File'),
      item('4_save', 1, 'workbench.action.files.save', 'Save'),
      item('5_autosave', 1, 'workbench.action.toggleAutoSave', 'Auto Save'),
      item('5_brcode_file', 1, 'brcode.renameFile', 'Rename...'),
      item('5_brcode_file', 2, 'brcode.copyFile', 'Copy...'),
      item('5_brcode_file', 3, 'brcode.deleteFile', 'Delete'),
      item('6_close', 2, 'workbench.action.closeActiveEditor', 'Close Editor'),
      item('6_close', 3, 'workbench.action.closeFolder', 'Close Folder'),
      item('z_preferences', 1, 'workbench.action.openSettings', 'Settings'),
      item('z_preferences', 2, 'workbench.action.selectTheme', 'Color Theme'),
    ],
  },
  {
    id: 'edit',
    title: 'Edit',
    items: [
      item('1_do', 1, 'undo', 'Undo'),
      item('1_do', 2, 'redo', 'Redo'),
      item('3_find', 1, 'actions.find', 'Find'),
      item('3_find', 2, 'editor.action.startFindReplaceAction', 'Replace'),
      item('4_find_global', 1, 'workbench.action.findInFiles', 'Find in Files'),
      item('4_find_global', 2, 'workbench.action.replaceInFiles', 'Replace in Files'),
      item('5_insert', 1, 'editor.action.commentLine', 'Toggle Line Comment'),
      item('5_insert', 2, 'editor.action.blockComment', 'Toggle Block Comment'),
    ],
  },
  {
    id: 'selection',
    title: 'Selection',
    items: [
      item('1_basic', 1, 'editor.action.selectAll', 'Select All'),
      item('1_basic', 2, 'editor.action.smartSelect.expand', 'Expand Selection'),
      item('1_basic', 3, 'editor.action.smartSelect.shrink', 'Shrink Selection'),
      item('2_line', 1, 'editor.action.copyLinesUpAction', 'Copy Line Up'),
      item('2_line', 2, 'editor.action.copyLinesDownAction', 'Copy Line Down'),
      item('2_line', 3, 'editor.action.moveLinesUpAction', 'Move Line Up'),
      item('2_line', 4, 'editor.action.moveLinesDownAction', 'Move Line Down'),
      item('2_line', 5, 'editor.action.duplicateSelection', 'Duplicate Selection'),
      item('3_multi', 2, 'editor.action.insertCursorAbove', 'Add Cursor Above'),
      item('3_multi', 3, 'editor.action.insertCursorBelow', 'Add Cursor Below'),
    ],
  },
  {
    id: 'view',
    title: 'View',
    items: [
      item('1_open', 1, 'brcode.showPalette', 'Command Palette...'),
      item('2_appearance', 1, 'workbench.action.toggleSidebarVisibility', 'Primary Side Bar'),
      item('2_appearance', 2, 'workbench.action.togglePanel', 'Panel'),
      item('2_appearance', 3, 'brcode.statusBarItems', 'Status Bar Items...'),
      item('2_appearance', 4, 'editor.action.toggleMinimap', 'Minimap'),
      item('2_zoom', 1, 'workbench.action.zoomIn', 'Zoom In'),
      item('2_zoom', 2, 'workbench.action.zoomOut', 'Zoom Out'),
      item('2_zoom', 3, 'workbench.action.zoomReset', 'Reset Zoom'),
      item('3_views', 1, 'workbench.view.explorer', 'Explorer'),
      item('3_views', 2, 'workbench.view.search', 'Search'),
      item('3_views', 3, 'workbench.view.scm', 'Source Control'),
      item('3_views', 4, 'workbench.view.debug', 'Run'),
      item('3_views', 5, 'workbench.view.extensions', 'Extensions'),
      item('3_views', 6, 'workbench.view.remote', 'Remote Explorer'),
      item('4_panels', 1, 'workbench.actions.view.problems', 'Problems'),
      item('4_panels', 2, 'workbench.action.output.show', 'Output'),
      item('4_panels', 3, 'workbench.action.terminal.toggleTerminal', 'Terminal'),
      item('4_panels', 4, 'workbench.view.testing', 'Testing'),
      item('6_editor', 1, 'editor.action.toggleWordWrap', 'Word Wrap'),
      item('6_editor', 2, 'editor.action.fontZoomIn', 'Editor Font Zoom In'),
      item('6_editor', 3, 'editor.action.fontZoomOut', 'Editor Font Zoom Out'),
    ],
  },
  {
    id: 'go',
    title: 'Go',
    items: [
      item('3_global_nav', 1, 'workbench.action.quickOpen', 'Go to File...'),
      item('3_global_nav', 2, 'workbench.action.showAllSymbols', 'Go to Symbol in Workspace...'),
      item('4_symbol_nav', 1, 'editor.action.quickOutline', 'Go to Symbol in Editor...'),
      item('4_symbol_nav', 2, 'editor.action.revealDefinition', 'Go to Definition'),
      item('4_symbol_nav', 5, 'editor.action.goToReferences', 'Go to References'),
      item('5_infile_nav', 1, 'workbench.action.gotoLine', 'Go to Line/Column...'),
      item('5_infile_nav', 2, 'editor.action.jumpToBracket', 'Go to Bracket'),
      item('6_problem_nav', 1, 'editor.action.marker.nextInFiles', 'Next Problem'),
      item('6_problem_nav', 2, 'editor.action.marker.prevInFiles', 'Previous Problem'),
    ],
  },
  {
    id: 'run',
    title: 'Run',
    items: [
      item('1_debug', 1, 'workbench.action.debug.start', 'Start Debugging'),
      item('1_debug', 2, 'workbench.action.debug.run', 'Run Without Debugging'),
      item('1_debug', 3, 'workbench.action.debug.stop', 'Stop Debugging'),
      item('3_step', 4, 'workbench.action.debug.continue', 'Continue'),
      item('z_view', 1, 'workbench.view.debug', 'Run and Debug'),
    ],
  },
  {
    id: 'terminal',
    title: 'Terminal',
    items: [
      item('1_terminal', 1, 'workbench.action.terminal.toggleTerminal', 'Show Terminal'),
      item('3_run', 1, 'workbench.action.tasks.runTask', 'Run Task...'),
      item('3_run', 3, 'workbench.action.terminal.runActiveFile', 'Run Active File'),
    ],
  },
  {
    id: 'help',
    title: 'Help',
    items: [
      item('1_welcome', 2, 'brcode.showPalette', 'Show All Commands'),
      item('1_welcome', 3, 'workbench.action.openDocumentationUrl', 'Documentation'),
      item('1_welcome', 4, 'brcode.copyGuideForChat', 'Copy Guide for Chat'),
      item('1_welcome', 5, 'brcode.reportAiContent', 'Report AI Content...'),
      item('5_tools', 1, 'brcode.deviceCheck', 'Device Check'),
      item('5_tools', 2, 'brcode.extensionHost.showStatus', 'Extension Host Status'),
      item('4_legal', 2, 'brcode.openLicenses', 'Open Source Licenses'),
    ],
  },
];

/**
 * VS Code's menu order (MenuRegistry): groups sorted by name, items in a group by order then title, a separator
 * between groups. Items whose command BRcode lacks are left out, and so are the groups they empty.
 */
export function menuGroups(items: MenubarItem[], has: (command: string) => boolean): MenubarItem[][] {
  const groups = new Map<string, MenubarItem[]>();
  for (const it of items) {
    if (has(it.command)) {
      groups.set(it.group, [...(groups.get(it.group) ?? []), it]);
    }
  }
  return [...groups.keys()]
    .sort()
    .map(g => groups.get(g)!.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title)));
}
