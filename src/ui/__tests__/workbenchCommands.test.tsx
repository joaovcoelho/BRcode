/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import ReactTestRenderer from 'react-test-renderer';

const mockHandlers: Record<string, (args?: unknown[]) => Promise<unknown>> = {};

jest.mock('../../host/commands', () => ({
  SAVE_FILE_COMMAND_ID: 'workbench.action.files.save',
  EDITOR_MENU_COMMANDS: [],
  setSaveBridge: jest.fn(),
  bindCommand: (id: string, handler: (args?: unknown[]) => Promise<unknown>) => {
    mockHandlers[id] = handler;
  },
  listCommands: () => [
    {id: 'workbench.view.explorer', title: 'Show Explorer'},
    {id: 'workbench.action.quickOpen', title: 'Go to File'},
    {id: 'workbench.action.gotoLine', title: 'Go to Line'},
    {id: 'workbench.action.zoomIn', title: 'Zoom In'},
    {id: 'workbench.action.toggleAutoSave', title: 'Toggle Auto Save'},
    {id: 'editor.action.goToReferences', title: 'Go to References'},
    {id: 'editor.action.quickOutline', title: 'Go to Symbol in Editor'},
    {id: 'workbench.action.showAllSymbols', title: 'Go to Symbol in Workspace'},
    {id: 'workbench.action.openSettings', title: 'Open Settings'},
    {id: 'workbench.action.selectTheme', title: 'Color Theme'},
    {id: 'markdown.showPreview', title: 'Markdown: Open Preview'},
    {id: 'markdown.showSource', title: 'Markdown: Open Source File'},
    {id: 'markdown.togglePreview', title: 'Markdown: Toggle Preview'},
  ],
}));
jest.mock('../../host/app', () => ({clipboard: jest.fn()}));
const mockUpdate = jest.fn(async (..._args: unknown[]) => {});
const mockConfig: Record<string, unknown> = {};
jest.mock('../../host/configuration', () => ({
  getConfiguration: (key: string) => mockConfig[key],
  updateConfiguration: (...args: unknown[]) => mockUpdate(...args),
}));
jest.mock('../../host/debug', () => ({}));
jest.mock('../../host/extHost', () => ({}));
jest.mock('../../host/extensions', () => ({}));
jest.mock('../../host/languageFeatures', () => ({}));
jest.mock('../../host/marketplace', () => ({}));
jest.mock('../../host/mirror', () => ({}));
jest.mock('../../host/output', () => ({}));
jest.mock('../../host/scm', () => ({}));
jest.mock('../../host/tasks', () => ({}));
jest.mock('../../host/workspace', () => ({toFileUri: (uri: string) => uri.replace('content://saf/', 'file:///w/')}));
jest.mock('../../host/workbench', () => ({
  OPEN_FILE_COMMAND_ID: 'brcode.openFile',
  SHOW_EXTENSION_VIEWS_COMMAND_ID: 'brcode.showExtensionViews',
  SHOW_PALETTE_COMMAND_ID: 'brcode.showPalette',
}));
jest.mock('../ExtensionsView', () => ({}));
jest.mock('../HtmlPreview', () => ({HtmlPreview: () => null}));
jest.mock('../ImagePreview', () => ({zoomPicture: jest.fn(() => true)}));
jest.mock('../codeActions', () => ({}));
jest.mock('../panelHost', () => ({}));
jest.mock('../shell/useWorkbenchFeeds', () => ({}));

import {commandIdForKey} from '../../host/keybindings';
import {useQuickAccess} from '../quickAccess';
import {useWorkbenchCommands} from '../shell/useWorkbenchCommands';

jest.mock('../keyboard/controller', () => ({captureKeyboard: () => undefined, contributeToggleCommand: jest.fn(), useKeyboardVisibility: jest.fn()}));

const run = async (id: string, ctx: object = {monaco: {current: null}}) => {
  let commands!: ReturnType<typeof useWorkbenchCommands>;
  function Probe() {
    commands = useWorkbenchCommands(ctx as unknown as Parameters<typeof useWorkbenchCommands>[0]);
    return null;
  }
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<Probe />);
  });
  await ReactTestRenderer.act(async () => {
    await mockHandlers[id]();
  });
  return commands;
};

test.each([
  ['brcode.showPalette', '>'],
  ['workbench.action.showCommands', '>'],
  ['workbench.action.quickOpen', ''],
])('US2-AC5: %s opens the one list with "%s" in the field and no help rows', async (id, value) => {
  useQuickAccess.setState({open: false});
  await run(id);
  expect(useQuickAccess.getState()).toMatchObject({open: true, value, help: false});
});

test.each([
  ['workbench.action.gotoLine', ':'],
  ['workbench.action.showAllSymbols', '#'],
])('US5-AC5: %s opens the list with "%s"', async (id, value) => {
  useQuickAccess.setState({open: false});
  await run(id);
  expect(useQuickAccess.getState()).toMatchObject({open: true, value, help: false});
});

test('Go to References and Go to Symbol in Editor run the Monaco action of the same id', async () => {
  const action = jest.fn();
  function Probe() {
    useWorkbenchCommands({monaco: {current: {action}}} as unknown as Parameters<typeof useWorkbenchCommands>[0]);
    return null;
  }
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<Probe />);
  });

  await mockHandlers['editor.action.goToReferences']();
  await mockHandlers['editor.action.quickOutline']();

  expect(action.mock.calls).toEqual([['editor.action.goToReferences'], ['editor.action.quickOutline']]);
});

async function pickWidget(openUri: string) {
  const loadFile = jest.fn(async () => {});
  const goto = jest.fn();
  const commands = await run('workbench.action.showAllSymbols', {monaco: {current: {goto}}, loadFile, selectedUriRef: {current: openUri}});
  await ReactTestRenderer.act(async () => {
    await commands.openSymbol({name: 'Widget', containerName: 'ui', uri: 'file:///w/b.ts', line: 12});
  });
  return {loadFile, goto};
}

test('Go to Symbol in Workspace: a picked symbol opens the file at its line', async () => {
  const {loadFile, goto} = await pickWidget('content://saf/a.ts');
  expect(loadFile).toHaveBeenCalledWith({uri: 'file:///w/b.ts', name: 'b.ts'}, 12);
  expect(goto).not.toHaveBeenCalled();
});

test('a symbol in the open file moves the cursor instead of reloading the file', async () => {
  const {loadFile, goto} = await pickWidget('content://saf/b.ts');
  expect(goto).toHaveBeenCalledWith(12);
  expect(loadFile).not.toHaveBeenCalled();
});

test('menu bar commands: a view opens its sidebar, zoom steps window.zoomLevel, Auto Save toggles files.autoSave', async () => {
  const setActiveActivity = jest.fn();
  const setSidebarOpen = jest.fn();
  function Probe() {
    useWorkbenchCommands({monaco: {current: null}, setActiveActivity, setSidebarOpen} as unknown as Parameters<typeof useWorkbenchCommands>[0]);
    return null;
  }
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<Probe />);
  });
  await mockHandlers['workbench.view.explorer']();
  expect(setActiveActivity).toHaveBeenCalledWith('explorer');
  expect(setSidebarOpen).toHaveBeenCalledWith(true);
  mockConfig['window.zoomLevel'] = 5;
  await mockHandlers['workbench.action.zoomIn']();
  expect(mockUpdate).toHaveBeenLastCalledWith('window.zoomLevel', 5, 'user');
  mockConfig['files.autoSave'] = 'off';
  await mockHandlers['workbench.action.toggleAutoSave']();
  expect(mockUpdate).toHaveBeenLastCalledWith('files.autoSave', 'afterDelay', 'user');
});

test('the Markdown commands turn the preview on, off and over; Ctrl+Shift+V turns it over', async () => {
  const previewShown = jest.fn();
  function Probe() {
    useWorkbenchCommands({monaco: {current: null}, previewShown} as unknown as Parameters<typeof useWorkbenchCommands>[0]);
    return null;
  }
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<Probe />);
  });
  await mockHandlers['markdown.showPreview']();
  await mockHandlers['markdown.showSource']();
  await mockHandlers[commandIdForKey('ctrl+shift+v')!]();
  expect(previewShown.mock.calls).toEqual([[true], [false], [undefined]]);
});

test('openSettings passes its first string argument as the search query, like VS Code', async () => {
  const openSettings = jest.fn();
  function Probe() {
    useWorkbenchCommands({monaco: {current: null}, openSettings} as unknown as Parameters<typeof useWorkbenchCommands>[0]);
    return null;
  }
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<Probe />);
  });
  await mockHandlers['workbench.action.openSettings'](['brcode.keyboard.openOn']);
  expect(openSettings).toHaveBeenLastCalledWith('brcode.keyboard.openOn');
  await mockHandlers['workbench.action.openSettings']([]);
  expect(openSettings).toHaveBeenLastCalledWith('');
});

test('Color Theme lists the themes with the current one marked and applies the pick', async () => {
  const {useExtensionPrompts} = require('../../host/quickInput') as typeof import('../../host/quickInput');
  const openSettings = jest.fn();
  function Probe() {
    useWorkbenchCommands({monaco: {current: null}, openSettings} as unknown as Parameters<typeof useWorkbenchCommands>[0]);
    return null;
  }
  await ReactTestRenderer.act(async () => {
    ReactTestRenderer.create(<Probe />);
  });
  mockConfig['workbench.colorTheme'] = 'Light 2026';
  await mockHandlers['workbench.action.selectTheme']();
  const prompt = useExtensionPrompts.getState().prompt;
  if (prompt?.kind !== 'pick') {
    throw new Error('no pick');
  }
  const rows = prompt.items as {handle: number; label: string; description?: string}[];
  expect(rows.filter(r => r.description === 'current')).toHaveLength(1);
  const other = rows.find(r => r.description !== 'current')!;
  prompt.send({event: 'selection', handles: [other.handle]});
  prompt.send({event: 'accept'});
  expect(mockUpdate).toHaveBeenLastCalledWith('workbench.colorTheme', expect.any(String), 'user');
  expect(mockUpdate.mock.lastCall![1]).not.toBe('Light 2026');
  expect(useExtensionPrompts.getState().prompt).toBeUndefined();
  expect(openSettings).not.toHaveBeenCalled();
  delete mockConfig['workbench.colorTheme'];
});
