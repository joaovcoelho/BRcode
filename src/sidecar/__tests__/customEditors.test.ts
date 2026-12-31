/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// The vendor TS does not load under the RN Jest preset; customEditors.ts is only required for its shape.
jest.mock('../webviewBytes', () => ({pageBytes: {drop: () => {}}}));
jest.mock('../../../vendor/vscode/src/vs/base/common/cancellation', () => ({CancellationToken: {None: {}}}));
jest.mock('../../../vendor/vscode/src/vs/base/common/uri', () => ({URI: {file: (path: string) => ({path}), revive: () => ({fsPath: ''})}}));
jest.mock('../../../vendor/vscode/src/vs/workbench/api/common/extHost.protocol', () => ({ExtHostContext: {}}));

test('an editor closed while its extension is still starting is never made', async () => {
  // Typed by hand: the module's own types would pull the vendor sources into the app's type check.
  const {customEditors} = require('../customEditors') as {
    customEditors: (emit: () => void) => {
      handlers: Record<string, (...args: unknown[]) => void>;
      request: (rpc: never, name: string, args: object) => Promise<null>;
    };
  };
  let started!: () => void;
  const host = {
    $activateByEvent: () => new Promise<void>(resolve => (started = resolve)),
    $createCustomDocument: jest.fn(async () => ({})),
    $resolveCustomEditor: jest.fn(async () => {}),
  };
  const rpc = {getProxy: () => host} as never;
  const editors = customEditors(() => {});
  editors.handlers['MainThreadCustomEditors.$registerCustomEditorProvider']({location: {}}, 'v', {});
  const opening = editors.request(rpc, 'openCustomEditor', {viewType: 'v', handle: 'h', path: '/a.pdf'});
  await editors.request(rpc, 'closeCustomEditor', {handle: 'h'});
  started();
  await opening;
  expect(host.$createCustomDocument).not.toHaveBeenCalled();
  expect(host.$resolveCustomEditor).not.toHaveBeenCalled();
});
