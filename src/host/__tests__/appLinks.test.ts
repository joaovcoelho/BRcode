/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

jest.mock('../extHost', () => ({
  invokeMainThread: jest.fn(),
  isWorkspaceTrusted: jest.fn(),
  getExtHostStatus: jest.fn(),
  onExtHostReady: jest.fn(),
}));
jest.mock('../../core/workspace', () => ({getPublishedIdentity: jest.fn(() => ({posixRoot: '/w'}))}));

import {Linking} from 'react-native';
import {openAppLink, wireAppLinks} from '../appLinks';
import {getExtHostStatus, invokeMainThread, isWorkspaceTrusted, onExtHostReady} from '../extHost';

const invoke = invokeMainThread as jest.Mock;
const status = getExtHostStatus as jest.Mock;
const onReady = onExtHostReady as jest.Mock;
const trusted = isWorkspaceTrusted as jest.Mock;
const URL = 'brcode://pub.ext/cb?code=1&state=s';

beforeEach(() => {
  invoke.mockReset();
  trusted.mockReturnValue(true);
});

test('an untrusted workspace drops the link before it reaches the extension host', async () => {
  trusted.mockReturnValue(false);
  await expect(openAppLink(URL, jest.fn())).resolves.toBe(false);
  expect(invoke).not.toHaveBeenCalled();
});

test('other schemes are ignored', async () => {
  await expect(openAppLink('vscode://pub.ext/cb', jest.fn())).resolves.toBe(false);
  expect(invoke).not.toHaveBeenCalled();
});

test('a requested callback is delivered without asking', async () => {
  invoke.mockResolvedValueOnce({status: 'delivered'});
  const confirm = jest.fn();
  await expect(openAppLink(URL, confirm)).resolves.toBe(true);
  expect(confirm).not.toHaveBeenCalled();
});

test('an unrequested link is delivered only after the user says yes', async () => {
  invoke.mockResolvedValueOnce({status: 'confirm', extension: 'Ext'}).mockResolvedValueOnce({status: 'delivered'});
  const confirm = jest.fn(async () => true);
  await expect(openAppLink(URL, confirm)).resolves.toBe(true);
  expect(confirm).toHaveBeenCalledWith('Ext', URL);
  expect(invoke).toHaveBeenLastCalledWith('handleExternalUri', {uri: URL, confirmed: true});
});

test('a refused confirm sends nothing more', async () => {
  invoke.mockResolvedValueOnce({status: 'confirm', extension: 'Ext'});
  await expect(openAppLink(URL, jest.fn(async () => false))).resolves.toBe(false);
  expect(invoke).toHaveBeenCalledTimes(1);
});

test('the confirm dialog text never holds the query', async () => {
  const {Alert} = require('react-native');
  const spy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  invoke.mockResolvedValueOnce({status: 'confirm', extension: 'Ext'});
  openAppLink(URL);
  await new Promise(r => setImmediate(r));
  expect(spy.mock.calls[0][1]).toBe('Ext will receive:\nbrcode://pub.ext/cb');
  spy.mockRestore();
});

describe('wireAppLinks', () => {
  const flushPromises = () => new Promise(r => setImmediate(r));

  function wire(initial: string | null) {
    jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(initial);
    const listener = jest.spyOn(Linking, 'addEventListener').mockReturnValue({remove: jest.fn()});
    wireAppLinks();
    return {
      ready: onReady.mock.calls[0][0] as () => void,
      warmStart: listener.mock.calls[0][1] as (e: {url: string}) => void,
    };
  }

  beforeEach(() => {
    onReady.mockReset();
    invoke.mockResolvedValue({status: 'delivered'});
  });

  test('a cold-start link waits for the extension host and is delivered once it is ready', async () => {
    status.mockReturnValue({state: 'starting'});
    const {ready} = wire(URL);
    await flushPromises();
    expect(invoke).not.toHaveBeenCalled();
    status.mockReturnValue({state: 'ready'});
    ready();
    await flushPromises();
    expect(invoke).toHaveBeenCalledTimes(1);
    ready();
    await flushPromises();
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  test('a link that arrives while the host is ready is delivered at once', async () => {
    status.mockReturnValue({state: 'ready'});
    const {warmStart} = wire(null);
    warmStart({url: URL});
    await flushPromises();
    expect(invoke).toHaveBeenCalledTimes(1);
  });
});
