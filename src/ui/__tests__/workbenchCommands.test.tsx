/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import ReactTestRenderer from 'react-test-renderer';

const mockHandlers: Record<string, () => Promise<unknown>> = {};

jest.mock('../../host/commands', () => ({
  SAVE_FILE_COMMAND_ID: 'workbench.action.files.save',
  setSaveBridge: jest.fn(),
  bindCommand: (id: string, handler: () => Promise<unknown>) => {
    mockHandlers[id] = handler;
  },
  listCommands: () => [
    {id: 'editor.action.goToReferences', title: 'Go to References'},
    {id: 'editor.action.quickOutline', title: 'Go to Symbol in Editor'},
  ],
}));
jest.mock('../../host/app', () => ({clipboard: jest.fn()}));
jest.mock('../../host/debug', () => ({}));
jest.mock('../../host/extHost', () => ({}));
jest.mock('../../host/extensions', () => ({}));
jest.mock('../../host/languageFeatures', () => ({}));
jest.mock('../../host/marketplace', () => ({}));
jest.mock('../../host/mirror', () => ({}));
jest.mock('../../host/output', () => ({}));
jest.mock('../../host/scm', () => ({}));
jest.mock('../../host/tasks', () => ({}));
jest.mock('../../host/workspace', () => ({}));
jest.mock('../../host/workbench', () => ({
  OPEN_FILE_COMMAND_ID: 'brcode.openFile',
  SHOW_EXTENSION_VIEWS_COMMAND_ID: 'brcode.showExtensionViews',
  SHOW_PALETTE_COMMAND_ID: 'brcode.showPalette',
}));
jest.mock('../ExtensionsView', () => ({}));
jest.mock('../codeActions', () => ({}));
jest.mock('../panelHost', () => ({}));
jest.mock('../shell/useWorkbenchFeeds', () => ({}));

import {useWorkbenchCommands} from '../shell/useWorkbenchCommands';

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
