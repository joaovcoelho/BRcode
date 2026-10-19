/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import ReactTestRenderer from 'react-test-renderer';

jest.mock('../../host/pty', () => ({resize: jest.fn(() => Promise.resolve())}));
jest.mock('../../host/configuration', () => ({getConfiguration: jest.fn()}));
jest.mock('../../host/workspace', () => ({getWorkspaceIdentity: jest.fn()}));
jest.mock('../../host/mirror', () => ({syncPosix: jest.fn()}));
jest.mock('../../host/files', () => ({FileError: class extends Error {}}));

import {getConfiguration} from '../../host/configuration';
import {resize} from '../../host/pty';
import {TerminalView} from '../TerminalView';
import {createTermBind, nativeTerminal, onPanelMetrics} from '../terminal';

const config = getConfiguration as jest.Mock;

function render(el: React.ReactElement) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(el);
  });
  return tree;
}

beforeEach(() => jest.clearAllMocks());

test('line mode renders the text; a native session id renders BRTerminalView bound to it', () => {
  const line = render(<TerminalView text="$ ls" />);
  expect(line.root.findByProps({testID: 'term-text'}).props.children).toBe('$ ls');

  const onCtrlUsed = jest.fn();
  const native = render(
    <TerminalView text="ignored" nativeSessionId="s1" ctrlArmed onCtrlUsed={onCtrlUsed} />,
  );
  const host = native.root.findByProps({testID: 'term-native'});
  expect(host.props.sessionId).toBe('s1');
  expect(host.props.ctrlArmed).toBe(true);
  expect(host.props.editable).toBe(true);
  host.props.onCtrlUsed();
  expect(onCtrlUsed).toHaveBeenCalledTimes(1);
  expect(native.root.findAllByProps({testID: 'term-text'})).toHaveLength(0);
});

test('the renderer setting defaults to native; native skips the JS resize estimate', async () => {
  config.mockReturnValue(undefined);
  expect(nativeTerminal()).toBe(true);
  config.mockImplementation(() => {
    throw new Error('no services');
  });
  expect(nativeTerminal()).toBe(true);

  const bind = {...createTermBind(), mode: 'pty' as const, session: {id: 's1', title: 'sh', cwd: '/'}};
  config.mockReturnValue('native');
  expect(nativeTerminal()).toBe(true);
  await onPanelMetrics(bind, 640, 160);
  expect(resize).not.toHaveBeenCalled();

  config.mockReturnValue('line');
  await onPanelMetrics(bind, 640, 160);
  expect(resize).toHaveBeenCalledWith('s1', 80, 10);
  expect(config).toHaveBeenCalledWith('brcode.terminal.renderer');
});
