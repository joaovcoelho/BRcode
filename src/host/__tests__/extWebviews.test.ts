/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {usePanels} from '../../services/panels';
import {getPublishedIdentity} from '../../core/workspace';
import {invokeMainThread} from '../extHost';
import {listExtensions} from '../extensions';
import {
  closeCustomEditor,
  disposeExtWebviewPanel,
  getExtWebview,
  handleWebviewEvent,
  listWebviewPanels,
  listWebviewViewProviders,
  openCustomEditor,
  postToExtWebview,
  reportPanelStates,
  setWebviewOnScreen,
  resetExtWebviews,
  resolveWebviewView,
  subscribeExtWebviews,
  subscribeWebviewMessages,
  webviewRoots,
} from '../extWebviews';
import {signalOf} from '../webviewSignals';

jest.mock('../extHost', () => ({invokeMainThread: jest.fn(async () => null)}));
jest.mock('../extensions', () => ({listExtensions: jest.fn(() => [])}));
jest.mock('../../core/workspace', () => ({getPublishedIdentity: jest.fn(() => null)}));

const invoke = invokeMainThread as jest.Mock;

describe('U11 ext webviews', () => {
  beforeEach(() => {
    resetExtWebviews();
    jest.clearAllMocks();
  });

  test('a custom editor is a page that is no panel tab, and may load from its built-in folder', async () => {
    handleWebviewEvent({type: 'webviewCustomEditorProvider', viewType: 'vscode.pdfPreview', extensionId: 'vscode.pdf-preview', location: '/app/eh/dist/extensions/pdf-preview'});
    const handle = await openCustomEditor('vscode.pdfPreview', '/ws/doc.pdf', 'doc.pdf');
    expect(invoke).toHaveBeenCalledWith('openCustomEditor', {viewType: 'vscode.pdfPreview', handle, path: '/ws/doc.pdf', title: 'doc.pdf'});
    expect(listWebviewPanels()).toEqual([]);
    expect(getExtWebview(handle)?.extensionId).toBe('vscode.pdf-preview');
    const root = 'file:///app/eh/dist/extensions/pdf-preview/preview-out';
    handleWebviewEvent({type: 'webviewOptions', handle, options: {localResourceRoots: [{scheme: 'file', path: '/app/eh/dist/extensions/pdf-preview/preview-out'}, {scheme: 'file', path: '/app/user'}]}});
    expect(webviewRoots(getExtWebview(handle)!)).toEqual([root.slice('file://'.length)]);
    closeCustomEditor(handle);
    expect(invoke).toHaveBeenLastCalledWith('closeCustomEditor', {handle});
    expect(getExtWebview(handle)).toBeUndefined();
  });

  test('a custom editor the host does not answer for leaves nothing behind', async () => {
    invoke.mockResolvedValueOnce(undefined);
    await expect(openCustomEditor('vscode.pdfPreview', '/ws/doc.pdf', 'doc.pdf')).rejects.toThrow('did not answer');
    const {handle} = invoke.mock.calls[0][1] as {handle: string};
    // A late answer: the sidecar is told to drop what it may still make.
    expect(invoke).toHaveBeenLastCalledWith('closeCustomEditor', {handle});
    expect(getExtWebview(handle)).toBeUndefined();
  });

  test('provider events add and remove a view provider', () => {
    handleWebviewEvent({type: 'webviewViewProvider', viewType: 'b.view', extensionId: 'pub.b'});
    handleWebviewEvent({type: 'webviewViewProvider', viewType: 'a.view', extensionId: 'pub.a'});
    expect(listWebviewViewProviders().map(p => p.viewType)).toEqual(['a.view', 'b.view']);
    handleWebviewEvent({type: 'webviewViewProviderRemoved', viewType: 'a.view'});
    expect(listWebviewViewProviders()).toEqual([{viewType: 'b.view', extensionId: 'pub.b'}]);
  });

  test('resolveWebviewView creates a view, calls the sidecar, and takes its HTML', async () => {
    const handle = await resolveWebviewView('x.view');
    expect(handle).toBe('view-1');
    expect(invoke).toHaveBeenCalledWith('resolveWebviewView', {viewType: 'x.view', handle: 'view-1'});
    handleWebviewEvent({type: 'webviewHtml', handle, html: '<script src="https://evil.test/a.js"></script>'});
    const html = getExtWebview(handle)?.html ?? '';
    expect(html).toContain('about:blank');
    expect(html).not.toContain('evil.test');
  });

  test('a failed resolve removes the view', async () => {
    invoke.mockRejectedValueOnce(new Error('boom'));
    await expect(resolveWebviewView('x.view')).rejects.toThrow('boom');
    expect(getExtWebview('view-1')).toBeUndefined();
  });

  test('a resolve the sidecar does not answer throws and removes the view', async () => {
    invoke.mockResolvedValueOnce(undefined);
    await expect(resolveWebviewView('x.view')).rejects.toThrow('the view did not open: the extension host did not answer');
    expect(getExtWebview('view-1')).toBeUndefined();
  });

  test('messages before a listener are queued and flushed on subscribe', () => {
    handleWebviewEvent({type: 'webviewMessage', handle: 'h1', message: '{"n":1}'});
    handleWebviewEvent({type: 'webviewMessage', handle: 'h1', message: '{"n":2}'});
    const fn = jest.fn();
    subscribeWebviewMessages('h1', fn);
    expect(fn.mock.calls).toEqual([['{"n":1}'], ['{"n":2}']]);
    handleWebviewEvent({type: 'webviewMessage', handle: 'h1', message: '{"n":3}'});
    expect(fn).toHaveBeenLastCalledWith('{"n":3}');
    expect(fn).toHaveBeenCalledTimes(3);
  });

  test("webviewMessage reaches only that handle's listeners; unsubscribe stops it", () => {
    const a = jest.fn();
    const b = jest.fn();
    const offA = subscribeWebviewMessages('h1', a);
    subscribeWebviewMessages('h2', b);
    handleWebviewEvent({type: 'webviewMessage', handle: 'h1', message: '{"n":1}'});
    expect(a).toHaveBeenCalledWith('{"n":1}');
    expect(b).not.toHaveBeenCalled();
    offA();
    handleWebviewEvent({type: 'webviewMessage', handle: 'h1', message: '{"n":2}'});
    expect(a).toHaveBeenCalledTimes(1);
  });

  test('panel create, title and dispose', () => {
    const spy = jest.fn();
    subscribeExtWebviews(spy);
    handleWebviewEvent({type: 'webviewPanelCreate', handle: 'p1', viewType: 'x.panel', extensionId: 'pub.x', title: 'First'});
    expect(listWebviewPanels()).toHaveLength(1);
    handleWebviewEvent({type: 'webviewPanelTitle', handle: 'p1', title: 'Second'});
    expect(listWebviewPanels()[0].title).toBe('Second');
    handleWebviewEvent({type: 'webviewPanelDispose', handle: 'p1'});
    expect(listWebviewPanels()).toHaveLength(0);
    expect(spy.mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  test('disposeExtWebviewPanel tells the sidecar and drops the panel', () => {
    handleWebviewEvent({type: 'webviewPanelCreate', handle: 'p1', viewType: 'x.panel', extensionId: 'pub.x', title: 'First'});
    disposeExtWebviewPanel('p1');
    expect(invoke).toHaveBeenCalledWith('disposeWebviewPanel', {handle: 'p1'});
    expect(listWebviewPanels()).toHaveLength(0);
  });

  test('a panel keeps what it asked for, a reveal counts unless it preserves focus, and panel states name the shown one', () => {
    handleWebviewEvent({type: 'webviewPanelCreate', handle: 'p1', viewType: 'x', extensionId: 'pub.x', panelOptions: {retainContextWhenHidden: true}});
    handleWebviewEvent({type: 'webviewPanelCreate', handle: 'p2', viewType: 'x', extensionId: 'pub.x'});
    expect(listWebviewPanels().map(p => p.retain)).toEqual([true, false]);
    handleWebviewEvent({type: 'webviewPanelReveal', handle: 'p1', showOptions: {preserveFocus: true}});
    expect(getExtWebview('p1')?.reveals).toBeUndefined();
    handleWebviewEvent({type: 'webviewPanelReveal', handle: 'p1', showOptions: {}});
    expect(getExtWebview('p1')?.reveals).toBe(1);
    reportPanelStates('p2');
    expect(invoke).toHaveBeenLastCalledWith('webviewPanelViewStates', {states: {p1: {active: false, visible: false}, p2: {active: true, visible: true}}});
  });

  test('icon and badge changes reach the row, and looking at the page makes them old news', () => {
    const said = () => signalOf(getExtWebview('p1')!.signal ?? {});
    handleWebviewEvent({type: 'webviewPanelCreate', handle: 'p1', viewType: 'x', extensionId: 'pub.x'});
    handleWebviewEvent({type: 'webviewIcon', handle: 'p1', icon: '/x/logo.svg'});
    expect(said()).toBeUndefined();
    handleWebviewEvent({type: 'webviewIcon', handle: 'p1', icon: '/x/logo-done.svg'});
    expect(said()).toBe('finished');
    setWebviewOnScreen('p1');
    expect(said()).toBeUndefined();
    handleWebviewEvent({type: 'webviewBadge', handle: 'p1', badge: 1});
    expect(said()).toBeUndefined();
    setWebviewOnScreen(null);
    handleWebviewEvent({type: 'webviewBadge', handle: 'p1', badge: 2});
    expect(said()).toBe('activity');
  });

  test('postToExtWebview calls the sidecar', async () => {
    await postToExtWebview('h1', {a: 1});
    expect(invoke).toHaveBeenCalledWith('postMessageToWebview', {handle: 'h1', message: {a: 1}});
  });
});

describe('webview taps count as user action', () => {
  beforeEach(() => {
    resetExtWebviews();
    usePanels.setState({direct: {until: 0}});
  });

  test('a message from a panel marks its extension', async () => {
    handleWebviewEvent({type: 'webviewPanelCreate', handle: 'p1', viewType: 'x.panel', extensionId: 'pub.ext'});
    await postToExtWebview('p1', {a: 1});
    expect(usePanels.getState().direct).toEqual({until: expect.any(Number), extensionId: 'pub.ext'});
  });

  test('a message from a view marks the extension that owns its provider', async () => {
    handleWebviewEvent({type: 'webviewViewProvider', viewType: 'x.view', extensionId: 'pub.view'});
    await resolveWebviewView('x.view');
    await postToExtWebview('view-1', {a: 1});
    expect(usePanels.getState().direct.extensionId).toBe('pub.view');
  });
});

describe('webviewRoots', () => {
  const dto = (options?: unknown) => ({
    handle: 'h1',
    kind: 'panel' as const,
    viewType: 'x.panel',
    extensionId: 'pub.ext',
    title: 't',
    html: '',
    options,
  });

  test('uses file localResourceRoots and drops other schemes', () => {
    (listExtensions as jest.Mock).mockReturnValue([{id: 'pub.ext', location: 'file:///data/ext'}]);
    (getPublishedIdentity as jest.Mock).mockReturnValue(null);
    const roots = webviewRoots(
      dto({
        localResourceRoots: [
          {scheme: 'file', path: '/data/ext/media'},
          {scheme: 'http', path: '/evil'},
        ],
      }),
    );
    expect(roots).toEqual(['/data/ext/media']);
  });

  test('defaults to the extension folder and posixRoot', () => {
    (listExtensions as jest.Mock).mockReturnValue([
      {id: 'other.ext', location: 'file:///data/extensions/other'},
      {id: 'pub.ext', location: 'file:///data/extensions/pub-1'},
    ]);
    (getPublishedIdentity as jest.Mock).mockReturnValue({posixRoot: 'file:///data/ws'});
    expect(webviewRoots(dto())).toEqual(['/data/extensions/pub-1', '/data/ws']);
  });

  test('drops roots outside the extension folders and the workspace, such as the user settings folder', () => {
    (listExtensions as jest.Mock).mockReturnValue([{id: 'pub.ext', location: 'file:///data/extensions/pub-1'}]);
    (getPublishedIdentity as jest.Mock).mockReturnValue({posixRoot: 'file:///data/ws'});
    const roots = webviewRoots(
      dto({
        localResourceRoots: [
          {scheme: 'file', path: '/data/files/user'},
          {scheme: 'file', path: '/data/extensions/pub-1/../../files/user'},
          {scheme: 'file', path: '/data/extensions/pub-1/media'},
          {scheme: 'file', path: '/data/ws'},
        ],
      }),
    );
    expect(roots).toEqual(['/data/extensions/pub-1/media', '/data/ws']);
  });

  test('drops what is missing', () => {
    (listExtensions as jest.Mock).mockReturnValue([]);
    (getPublishedIdentity as jest.Mock).mockReturnValue(null);
    expect(webviewRoots(dto())).toEqual([]);
  });
});
