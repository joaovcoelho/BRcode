/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';

jest.mock('../../../specs/NativeBRCoreApp', () => ({__esModule: true, default: {haptic: jest.fn()}}));

import {SelectionToolbar, toolbarTop, type SelectionMenu} from '../editor/SelectionToolbar';

const menu: SelectionMenu = {top: 200, bottom: 218, hasSelection: true, actions: [{id: 'editor.action.rename', label: 'Rename Symbol'}]};

const handlers = () => ({onCut: jest.fn(), onCopy: jest.fn(), onPaste: jest.fn(), onSelectAll: jest.fn(), onAction: jest.fn()});

function mount(props: Partial<SelectionMenu> = {}) {
  const calls = handlers();
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(<SelectionToolbar menu={{...menu, ...props}} height={600} {...calls} />);
  });
  const buttons = () => tree.root.findAll(n => n.props.accessibilityRole === 'button' && typeof n.type !== 'string' && n.props.onPress);
  const labels = () => [...new Set(buttons().map(n => n.props.accessibilityLabel as string))];
  const press = (label: string) =>
    ReactTestRenderer.act(() => {
      buttons().find(n => n.props.accessibilityLabel === label)!.props.onPress();
    });
  return {calls, buttons, labels, press};
}

test('every button is labelled, unfocusable and runs its action', () => {
  const bar = mount();
  expect(bar.labels()).toEqual(['Cut', 'Copy', 'Paste', 'Select All', 'More']);
  expect(bar.buttons().every(n => n.props.focusable === false)).toBe(true);
  ['Cut', 'Copy', 'Paste', 'Select All'].forEach(bar.press);
  expect(bar.calls.onCut).toHaveBeenCalledTimes(1);
  expect(bar.calls.onCopy).toHaveBeenCalledTimes(1);
  expect(bar.calls.onPaste).toHaveBeenCalledTimes(1);
  expect(bar.calls.onSelectAll).toHaveBeenCalledTimes(1);
});

test('More lists the page actions by Monaco label and runs one by id', () => {
  const bar = mount();
  bar.press('More');
  expect(bar.labels()).toEqual(['Close more actions', 'Rename Symbol']);
  expect(bar.buttons().every(n => n.props.focusable === false)).toBe(true);
  bar.press('Rename Symbol');
  expect(bar.calls.onAction).toHaveBeenCalledWith('editor.action.rename');
});

test('without a selection there is nothing to cut or copy', () => {
  expect(mount({hasSelection: false, actions: []}).labels()).toEqual(['Paste', 'Select All']);
});

test('the bar goes above the selection, below when there is no room, and to the top when neither fits', () => {
  expect(toolbarTop({top: 200, bottom: 218}, 44, 600)).toBe(148);
  expect(toolbarTop({top: 10, bottom: 28}, 44, 600)).toBe(60);
  expect(toolbarTop({top: 0, bottom: 600}, 44, 600)).toBe(0);
});
