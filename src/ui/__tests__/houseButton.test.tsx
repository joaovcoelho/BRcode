/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import ReactTestRenderer from 'react-test-renderer';

jest.mock('../../host/configuration', () => ({getConfiguration: () => undefined, onConfigurationChange: () => () => {}}));
jest.mock('../TerminalView', () => ({TerminalView: () => null}));
jest.mock('../remote/SshLostBar', () => ({SshLostBar: () => null}));
jest.mock('../shell/TerminalTabs', () => ({TerminalTabs: () => null}));

import {EmptyWorkspace} from '../EmptyWorkspace';
import {PanelHost} from '../panelHost';
import {expectHouse} from '../testing/expectHouse';

function render(el: React.ReactElement) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(el);
  });
  return tree;
}

const panel = {onSelectTab: () => {}, onClose: () => {}, termCmd: '', termLog: '', onTermCmd: () => {}, onRun: () => {}};

test('US4-AC2: Run, Restart and the test row Run are the house button', () => {
  const terminal = render(<PanelHost {...panel} activeTab="terminal" showRestart />);
  expectHouse(terminal, 'Run terminal command');
  expectHouse(terminal, 'Restart terminal');
  expectHouse(render(<PanelHost {...panel} activeTab="testing" tests={[{id: 't', label: 'adds'} as never]} />), 'Run adds');
});

test('US4-AC2: Create folder and Open folder are the house button', () => {
  const tree = render(<EmptyWorkspace onCreateFolder={() => {}} onOpenFolder={() => {}} />);
  expectHouse(tree, 'Create folder');
  expectHouse(tree, 'Open folder');
});
