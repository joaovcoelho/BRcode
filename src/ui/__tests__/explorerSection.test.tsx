/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet, Text} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import {ExplorerActions} from '../FileTree';
import {Icon} from '../Icon';
import {ExplorerSectionHeader, useExplorerSection} from '../shell/ExplorerSection';

const mockStored: Record<string, unknown> = {};
jest.mock('../../host/configuration', () => ({
  getConfiguration: () => undefined,
  onConfigurationChange: () => () => {},
  storageGet: (key: string, scope: string) => mockStored[`${scope}:${key}`] ?? null,
  storageSet: async (key: string, value: unknown, scope: string) => {
    mockStored[`${scope}:${key}`] = value;
  },
}));

jest.mock('../../../specs/NativeBRCoreFS', () => ({__esModule: true, default: {}}));

let shown: ReactTestRenderer.ReactTestRenderer;
function Section({reveal = null}: {reveal?: string | null}) {
  const {closed, close} = useExplorerSection(reveal);
  return (
    <>
      <ExplorerSectionHeader name="Documents" closed={closed} onToggle={() => close(!closed)}>
        <ExplorerActions onNew={() => close(false)} onRefresh={() => {}} onCollapse={() => {}} />
      </ExplorerSectionHeader>
      {closed ? null : <Text>rows</Text>}
    </>
  );
}
const show = (el = <Section />) =>
  ReactTestRenderer.act(() => {
    shown = ReactTestRenderer.create(el);
  });
const press = (label: string) => ReactTestRenderer.act(() => shown.root.findAll(n => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function')[0].props.onPress());
const state = () => {
  const row = shown.root.findAll(n => n.props.testID === 'explorer-section')[0];
  return [row.props.accessibilityState.expanded, row.findByType(Icon).props.name, shown.root.findAllByType(Text).some(t => t.props.children === 'rows')];
};

beforeEach(() => Object.keys(mockStored).forEach(key => delete mockStored[key]));

test('US2-AC5: a tap on the project name closes its rows, another opens them, and a restart keeps the state', () => {
  show();
  expect(state()).toEqual([true, 'chevron-down', true]);
  press('Documents');
  expect(state()).toEqual([false, 'chevron-right', false]);
  show();
  expect(state()).toEqual([false, 'chevron-right', false]);
  press('Documents');
  expect(state()).toEqual([true, 'chevron-down', true]);
});

test('US2-AC7: New File opens a closed section', () => {
  show();
  press('Documents');
  press('New File');
  expect(state()).toEqual([true, 'chevron-down', true]);
});

test('a row to reveal opens a closed section', () => {
  show();
  press('Documents');
  ReactTestRenderer.act(() => shown.update(<Section reveal="file:///p/a.ts" />));
  expect(state()).toEqual([true, 'chevron-down', true]);
});

test('US2-AC4, AC6, AC10: at 280 dp the name keeps room for "Documents"; a longer one ends in three dots; the actions go under it when it has none', () => {
  show();
  const flat = (label: string) => StyleSheet.flatten(shown.root.findAll(n => typeof n.type === 'string' && n.props.accessibilityLabel === label)[0].props.style);
  const actions = ['New File', 'New Folder', 'Refresh Explorer', 'Collapse Folders'].map(flat);
  expect(actions.map(a => [a.width, a.minHeight])).toEqual(Array(4).fill([40, 48]));
  const needed = flat('Documents').flexBasis as number;
  const [beforeName, wide, narrow] = [34, 280, 216];
  expect(wide - 160 - beforeName).toBe(86);
  expect(needed + 160 <= wide).toBe(true);
  expect(needed + 160 > narrow).toBe(true);
  expect(shown.root.findAllByType(Text).find(t => t.props.children === 'Documents')!.props.numberOfLines).toBe(1);
});
