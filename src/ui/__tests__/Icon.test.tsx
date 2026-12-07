/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet, Text} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import {ActivityBar} from '../ActivityBar';
import {Icon} from '../Icon';

function render(el: React.ReactElement) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(el);
  });
  return tree;
}

test('Icon renders the codicon codepoint for source-control in the codicon font', () => {
  const text = render(<Icon name="source-control" />).root.findByType(Text);
  expect(text.props.children).toBe(String.fromCharCode(0xea68));
  expect(StyleSheet.flatten(text.props.style).fontFamily).toBe('codicon');
  expect(text.props.accessible).toBe(false);
});

const BAR = {
  landscape: false,
  sidebarOpen: true,
  panelOpen: false,
  onActivity: jest.fn(),
  onTogglePanel: jest.fn(),
};

test('the selected activity reports accessibilityState.selected; others do not', () => {
  const tree = render(<ActivityBar {...BAR} active="search" scmCount={0} />);
  const state = (label: string) => tree.root.findByProps({accessibilityLabel: label}).props.accessibilityState;
  expect(state('Search')).toEqual({selected: true});
  expect(state('Explorer')).toEqual({selected: false});
  const closed = render(<ActivityBar {...BAR} sidebarOpen={false} active="search" scmCount={0} />);
  expect(closed.root.findByProps({accessibilityLabel: 'Search'}).props.accessibilityState).toEqual({selected: false});
});

test('the SCM badge shows the change count and hides at 0', () => {
  const badge = (n: number) =>
    render(<ActivityBar {...BAR} active="explorer" scmCount={n} />).root.findAllByProps({testID: 'scm-badge'});
  const three = badge(3);
  expect(three.length).toBeGreaterThan(0);
  expect(three[0].findByType(Text).props.children).toBe(3);
  expect(badge(0)).toHaveLength(0);
});

test('the Agent badge shows the waiting count, labels the tab and hides at 0', () => {
  const root = (n: number) => render(<ActivityBar {...BAR} active="explorer" scmCount={0} agentCount={n} />).root;
  const two = root(2);
  expect(two.findAllByProps({testID: 'agent-badge'})[0].findByType(Text).props.children).toBe(2);
  expect(two.findByProps({accessibilityLabel: 'Agent, 2 waiting'}).props.accessibilityRole).toBe('tab');
  expect(root(0).findAllByProps({testID: 'agent-badge'})).toHaveLength(0);
});

test('the panel toggle shows layout-panel when open and layout-panel-off when closed', () => {
  const iconOf = (panelOpen: boolean) =>
    render(<ActivityBar {...BAR} panelOpen={panelOpen} active="explorer" scmCount={0} />)
      .root.findByProps({accessibilityLabel: 'Panel'})
      .findByType(Icon).props.name;
  expect(iconOf(true)).toBe('layout-panel');
  expect(iconOf(false)).toBe('layout-panel-off');
});
