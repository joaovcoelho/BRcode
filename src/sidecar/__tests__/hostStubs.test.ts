/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

export {};

jest.mock('../../../vendor/vscode/src/vs/base/common/cancellation', () => ({CancellationToken: {None: {}}}));
jest.mock('../../../vendor/vscode/src/vs/workbench/api/common/extHost.protocol', () => ({ExtHostContext: {}}));
jest.mock('../../../vendor/vscode/src/vs/workbench/services/extensions/common/proxyIdentifier', () => ({SerializableObjectWithBuffers: class {}}));
jest.mock('../surface.json', () => ({
  MainThreadWebviewPanels: {$registerSerializer: 'undefined', $unregisterSerializer: 'undefined'},
  MainThreadTerminalService: {$setEnvironmentVariableCollection: 'undefined'},
}));

const {webviewHandlers} = require('../webviews') as {webviewHandlers: (emit: () => void) => Record<string, (...args: any[]) => unknown>};
const {terminalEnvHandlers} = require('../terminalEnv') as {terminalEnvHandlers: () => Record<string, (...args: any[]) => unknown>};
const {createActors} = require('../mainThread') as {
  createActors: (ctx: Record<string, unknown>) => (sid: string) => Record<string, (...args: unknown[]) => unknown>;
};

test('serializer and terminal environment methods are real handlers, not fallbacks', () => {
  const log = jest.fn();
  const inventory = new Map();
  const actor = createActors({log, onActivated: () => {}, commands: new Set<string>(), inventory, extra: {...webviewHandlers(() => {}), ...terminalEnvHandlers()}});
  actor('MainThreadWebviewPanels').$registerSerializer('v.type', {serializeBuffersForPostMessage: false});
  actor('MainThreadWebviewPanels').$unregisterSerializer('v.type');
  actor('MainThreadTerminalService').$setEnvironmentVariableCollection('a.one', false, undefined, []);
  expect(log).not.toHaveBeenCalled();
  expect(inventory.size).toBe(0);
});
