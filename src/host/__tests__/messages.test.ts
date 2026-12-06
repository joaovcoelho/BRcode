/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */


jest.mock('react-native', () => ({ToastAndroid: {LONG: 1, show: jest.fn()}}));

import {ToastAndroid} from 'react-native';
import {showNextRequest, usePanels} from '../../services/panels';
import {showMessage} from '../messages';
import {useExtensionPrompts} from '../quickInput';

const tick = () => new Promise(resolve => setImmediate(resolve));

beforeEach(() => {
  useExtensionPrompts.setState({prompt: undefined, progress: {}});
  usePanels.setState({open: 0, waiting: [], chipHidden: false, direct: {until: 0}});
});

test('an info message shows a toast with the name and text and waits for nothing', async () => {
  const toast = jest.fn();
  await expect(showMessage({severity: 1, message: 'Done', extensionName: 'Ext'}, toast)).resolves.toBeUndefined();
  expect(toast).toHaveBeenCalledWith('Ext: Done', ToastAndroid.LONG);
  expect(usePanels.getState().waiting).toHaveLength(0);
});

test('an error waits as a message item and the chosen button resolves its handle', async () => {
  const result = showMessage({severity: 3, message: 'Broke', detail: 'why', extensionId: 'a.b', extensionName: 'Ext', items: [{title: 'Retry', handle: 7}]}, jest.fn());
  await tick();
  const [item] = usePanels.getState().waiting;
  expect(item.request).toMatchObject({kind: 'message', severity: 'error', reason: 'Broke\nwhy'});
  showNextRequest();
  await tick();
  const prompt = useExtensionPrompts.getState().prompt as any;
  expect(prompt.items).toEqual([{title: 'Retry', handle: 7}]);
  prompt.resolve(7);
  await expect(result).resolves.toBe(7);
});

test('an info message with buttons waits as an info item and the chosen button resolves its handle', async () => {
  const toast = jest.fn();
  const result = showMessage({severity: 1, message: 'Pick', extensionName: 'Ext', items: [{title: 'A', handle: 1}, {title: 'B', handle: 2}]}, toast);
  await tick();
  const [item] = usePanels.getState().waiting;
  expect(item.request).toMatchObject({kind: 'message', severity: 'info', reason: 'Pick'});
  showNextRequest();
  await tick();
  const prompt = useExtensionPrompts.getState().prompt as any;
  expect(prompt.items).toEqual([{title: 'A', handle: 1}, {title: 'B', handle: 2}]);
  prompt.resolve(2);
  await expect(result).resolves.toBe(2);
  expect(toast).not.toHaveBeenCalled();
});
