/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {ICommandService, ILogService, getServices} from '../../core';
import {bootHost, disposeHost} from '..';
import {DEFAULT_KEYBINDINGS} from '../keybindings';
import {
  SAVE_FILE_COMMAND_ID,
  executeCommand,
  getContext,
  listCommands,
  setContext,
  setSaveBridge,
} from '../commands';

jest.mock('../../../specs/NativeBRCore', () => ({
  __esModule: true,
  default: {
    getArchitecture: jest.fn(() => 'arm64-v8a'),
  },
}));

jest.mock('../../../specs/NativeBRCoreApp', () => ({
  __esModule: true,
  default: {
    appDirs: jest.fn(() => ({
      appRoot: '/files',
      tmpDir: '/cache',
      userDataPath: '/files/user',
      extensionsPath: '/files/extensions',
      nativeLibDir: '/lib',
    })),
  },
}));

jest.mock('../../../specs/NativeBRCorePty', () => ({
  __esModule: true,
  default: {
    spawn: jest.fn(),
    write: jest.fn(),
    resize: jest.fn(),
    kill: jest.fn(),
    read: jest.fn(),
    waitFor: jest.fn(() => new Promise(() => {})),
  },
}));

describe('G-CMD', () => {
  beforeEach(async () => {
    setSaveBridge(null);
    await disposeHost();
    await bootHost();
  });

  afterEach(async () => {
    setSaveBridge(null);
    await disposeHost();
  });

  test('every default shortcut runs a command that exists', () => {
    const known = new Set([...listCommands().map(cmd => cmd.id), 'workbench.action.showCommands']); // the palette is bound, not listed in itself
    expect(DEFAULT_KEYBINDINGS.map(row => row.command).filter(id => !known.has(id))).toEqual([]);
  });

  test('listCommands includes Save titled Save', () => {
    expect(listCommands()).toEqual(
      expect.arrayContaining([{id: SAVE_FILE_COMMAND_ID, title: 'Save'}]),
    );
    expect(listCommands().map(c => c.id)).toEqual([
      'workbench.action.files.save',
      'workbench.action.files.newFile',
      'actions.find',
      'editor.action.startFindReplaceAction',
      'workbench.action.gotoLine',
      'workbench.action.findInFiles',
      'workbench.action.replaceInFiles',
      'workbench.action.quickOpen',
      'editor.action.toggleWordWrap',
      'editor.action.fontZoomIn',
      'editor.action.fontZoomOut',
      'workbench.action.terminal.toggleTerminal',
      'workbench.action.closeActiveEditor',
      'workbench.action.closeFolder',
      'workbench.action.restartExtensionHost',
      'brcode.extensionHost.showStatus',
      'brcode.workspace.trust',
      'brcode.workspace.restrict',
      'brcode.marketplace.allowNetwork',
      'brcode.marketplace.stayOffline',
      'brcode.glibc.resetBuilds',
      'editor.action.showHover',
      'editor.action.revealDefinition',
      'editor.action.goToReferences',
      'editor.action.quickOutline',
      'workbench.action.showAllSymbols',
      'editor.action.formatDocument',
      'editor.action.rename',
      'editor.action.quickFix',
      'editor.action.refactor',
      'undo',
      'redo',
      'editor.action.commentLine',
      'editor.action.blockComment',
      'editor.action.selectAll',
      'editor.action.smartSelect.expand',
      'editor.action.smartSelect.shrink',
      'editor.action.copyLinesUpAction',
      'editor.action.copyLinesDownAction',
      'editor.action.moveLinesUpAction',
      'editor.action.moveLinesDownAction',
      'editor.action.duplicateSelection',
      'editor.action.insertCursorAbove',
      'editor.action.insertCursorBelow',
      'editor.action.jumpToBracket',
      'editor.action.marker.nextInFiles',
      'editor.action.marker.prevInFiles',
      'workbench.view.explorer',
      'workbench.view.search',
      'workbench.view.scm',
      'workbench.view.debug',
      'workbench.view.extensions',
      'workbench.action.toggleSidebarVisibility',
      'workbench.action.togglePanel',
      'editor.action.toggleMinimap',
      'workbench.action.zoomIn',
      'workbench.action.zoomOut',
      'workbench.action.zoomReset',
      'workbench.action.toggleAutoSave',
      'workbench.action.terminal.runActiveFile',
      'brcode.renameFile',
      'brcode.copyFile',
      'brcode.deleteFile',
      'brcode.statusBarItems',
      'brcode.openLicenses',
      'workbench.action.openDocumentationUrl',
      'brcode.copyGuideForChat',
      'brcode.reportAiContent',
      'imagePreview.zoomIn',
      'imagePreview.zoomOut',
      'workbench.action.browser.openExternal',
      'markdown.showPreview',
      'markdown.showSource',
      'markdown.togglePreview',
      'workbench.actions.view.problems',
      'workbench.action.output.show',
      'workbench.action.output.clear',
      'git.refresh',
      'git.init',
      'workbench.action.debug.run',
      'workbench.action.debug.start',
      'workbench.action.debug.continue',
      'workbench.action.debug.stop',
      'workbench.extensions.action.installVSIX',
      'workbench.extensions.action.refresh',
      'workbench.action.tasks.runTask',
      'workbench.view.testing',
      'testing.refreshTests',
      'testing.runAll',
      'workbench.action.openSettings',
      'workbench.action.selectTheme',
      'copyFilePath',
      'brcode.syncWorkspace',
      'brcode.deviceCheck',
      'workbench.view.remote',
      'brcode.ssh.openTerminal',
      'openremotessh.explorer.add',
      'openremotessh.openConfigFile',
      'brcode.ssh.createKey',
      'brcode.ssh.importKey',
      'brcode.ssh.copyPublicKey',
    ]);
  });

  test('listCommands titles the navigation actions for the palette', () => {
    expect(listCommands()).toEqual(
      expect.arrayContaining([
        {id: 'editor.action.goToReferences', title: 'Go to References'},
        {id: 'editor.action.quickOutline', title: 'Go to Symbol in Editor'},
        {id: 'workbench.action.showAllSymbols', title: 'Go to Symbol in Workspace'},
      ]),
    );
  });

  test('executeCommand save invokes the AndroidFileService write bridge', async () => {
    const write = jest.fn(async (_tree: string, _uri: string, _text: string) => {});
    setSaveBridge(async () => {
      await write('tree', 'file:///a.txt', 'hello');
    });
    await executeCommand(SAVE_FILE_COMMAND_ID);
    expect(write).toHaveBeenCalledWith('tree', 'file:///a.txt', 'hello');
    await expect(
      getServices().get(ICommandService).executeCommand(SAVE_FILE_COMMAND_ID),
    ).resolves.toBeUndefined();
    expect(write).toHaveBeenCalledTimes(2);
  });

  test('unknown id fails closed', async () => {
    const error = jest.spyOn(getServices().get(ILogService), 'error');
    await expect(executeCommand('not.a.command')).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledWith('unknown command not.a.command');
  });

  test('setContext then getContext round-trips JSON', () => {
    setContext('editorDirty', true);
    expect(getContext('editorDirty')).toBe(true);
    expect(getContext('missing')).toBeNull();
  });
});
