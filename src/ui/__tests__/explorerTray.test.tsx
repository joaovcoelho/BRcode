/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import ReactTestRenderer from 'react-test-renderer';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import type {FileEntryDTO} from '../../host/files';
import {chromeTokens} from '../../host/themes';
import {SidebarPane} from '../shell/SidebarPane';

jest.mock('../../host/configuration', () => ({
  getConfiguration: () => undefined,
  onConfigurationChange: () => () => {},
}));
jest.mock('../../../specs/NativeBRCoreFS', () => ({
  __esModule: true,
  default: {getLastTreeUri: jest.fn(() => ''), hasPersistedPermission: jest.fn(() => false)},
}));
jest.mock('../ExtensionsView', () => ({ExtensionsView: () => null}));
jest.mock('../ScmView', () => ({ScmView: () => null}));
jest.mock('../AgentPane', () => ({AgentPane: () => null}));
jest.mock('../WebviewViewsPane', () => ({RestartExtHostAction: () => null, WebviewViewsPane: () => null}));

const nativeMethods = jest.requireActual('@react-native/jest-preset/jest/MockNativeMethods').default;
const METRICS = {frame: {x: 0, y: 0, width: 400, height: 800}, insets: {top: 0, left: 0, right: 0, bottom: 0}};
const ROOT = 'file:///w';
const LIB = {uri: `${ROOT}/lib`, name: 'lib', type: 'directory'} as FileEntryDTO;
const noop = jest.fn();

beforeEach(() => {
  nativeMethods.measureInWindow.mockImplementation((cb: (x: number, y: number, w: number, h: number) => void) =>
    cb(0, 100, 300, 30),
  );
});

function render(explorerMenu: (entry: FileEntryDTO, parentUri: string) => {label: string; onPress: () => void}[][]) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={METRICS}>
        <SidebarPane
      onCloseView={() => {}}
      webviewPanels={[]}
      extPanelHandle={null}
      onSelectPanel={() => {}}
          tokens={chromeTokens()}
          landscape={false}
          sidebarOpen
          activeActivity="explorer"
          workspaceName="ws"
          entries={[LIB]}
          expanded={{}}
          childrenByUri={{}}
          scm={{branch: '', changes: []} as never}
          search={{} as never}
          onOpenHit={noop}
          onOpenFolder={noop}
          onPreviewReplace={noop}
          onShowText={noop}
          debugStopped={undefined}
          breakLines={[]}
          onNew={noop}
          onRefresh={noop}
          onCollapse={noop}
          explorerMenu={explorerMenu}
          explorerRootUri={ROOT}
          onMove={noop}
          onClose={noop}
          onOpenFile={noop}
          onOpenDir={noop}
          onOpenDiff={noop}
          onOpenView={noop}
          openViews={[]}
          activeViewId={null}
          onSelectView={noop}
          onShowExtensions={noop}
          revealUri={null}
          currentUri={null}
          onRevealed={noop}
          onStatus={noop}
        />
      </SafeAreaProvider>,
    );
  });
  return tree;
}

const row = (tree: ReactTestRenderer.ReactTestRenderer) =>
  tree.root.findAll(n => n.props.accessibilityLabel === 'lib' && typeof n.props.onLongPress === 'function')[0];
const labels = (tree: ReactTestRenderer.ReactTestRenderer) =>
  tree.root.findAll(n => typeof n.type === 'string' && typeof n.props.accessibilityLabel === 'string').map(n => n.props.accessibilityLabel);

test('long press then lifting the finger without moving opens the row tray in groups', () => {
  const newFile = jest.fn();
  const menu = jest.fn(() => [[{label: 'New File...', onPress: newFile}], [{label: 'Delete', onPress: noop}]]);
  const tree = render(menu);
  ReactTestRenderer.act(() => row(tree).props.onLongPress({nativeEvent: {pageX: 10, pageY: 110}}));
  expect(labels(tree)).not.toContain('Explorer actions');
  ReactTestRenderer.act(() => row(tree).props.onPressOut({nativeEvent: {pageX: 10, pageY: 110}}));
  expect(menu).toHaveBeenCalledWith(LIB, ROOT);
  expect(labels(tree)).toEqual(expect.arrayContaining(['Explorer actions', 'New File...', 'Delete']));
  ReactTestRenderer.act(() =>
    tree.root.findAll(n => n.props.accessibilityLabel === 'New File...' && typeof n.props.onPress === 'function')[0].props.onPress(),
  );
  expect(newFile).toHaveBeenCalled();
  expect(labels(tree)).not.toContain('Explorer actions');
});

test('the row accessibility action opens the tray at once', () => {
  const tree = render(() => [[{label: 'Rename...', onPress: noop}]]);
  const target = tree.root.findAll(n => typeof n.type === 'string' && n.props.accessibilityActions?.[0]?.name === 'longpress')[0];
  expect(target.props.accessibilityActions).toEqual([{name: 'longpress', label: 'File actions'}]);
  ReactTestRenderer.act(() => target.props.onAccessibilityAction({nativeEvent: {actionName: 'longpress'}}));
  expect(labels(tree)).toEqual(expect.arrayContaining(['Explorer actions', 'Rename...']));
});
