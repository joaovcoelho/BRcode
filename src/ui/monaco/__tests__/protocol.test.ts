/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {acceptBufferVersion, encodeHostMessage, parseWebMessage} from '../protocol';

describe('monaco protocol', () => {
  test('load then saveRequest yields the edited string', () => {
    const load = encodeHostMessage({type: 'load', text: 'hello', language: 'python'});
    expect(JSON.parse(load).text).toBe('hello');
    expect(JSON.parse(load).language).toBe('python');
    const inbound = parseWebMessage(JSON.stringify({type: 'text', text: 'hello world'}));
    expect(inbound).toEqual({type: 'text', text: 'hello world'});
  });

  test('protocol JSON does not reference https CDN URLs', () => {
    const payload = encodeHostMessage({type: 'load', text: 'x'});
    expect(payload.includes('https://')).toBe(false);
  });

  test('a save payload may carry uri + versionId, only as the ack token for saveResult', () => {
    expect(parseWebMessage(JSON.stringify({type: 'text', text: 'body'}))).toEqual({
      type: 'text',
      text: 'body',
    });
    expect(
      parseWebMessage(JSON.stringify({type: 'text', text: 'b', uri: 'content://a', versionId: 4})),
    ).toEqual({type: 'text', text: 'b', uri: 'content://a', versionId: 4});
    // Malformed ack fields are dropped, the text still saves.
    const bad = parseWebMessage(JSON.stringify({type: 'text', text: 'b', uri: 7, versionId: 1.5}));
    expect(bad).toEqual({type: 'text', text: 'b'});
    expect(
      JSON.parse(encodeHostMessage({type: 'saveResult', ok: true, uri: 'content://a', versionId: 4})),
    ).toEqual({type: 'saveResult', ok: true, uri: 'content://a', versionId: 4});
  });

  describe('save acknowledgement in the page (#1)', () => {
    const {saveAcked, html} = require('../../../../scripts/copy-monaco') as {
      saveAcked: (msg: object, uri: string | null, version: number) => boolean;
      html: string;
    };
    const ack = {type: 'saveResult', ok: true, uri: 'content://a', versionId: 5};

    test('a result for the saved buffer and version clears dirty', () => {
      expect(saveAcked(ack, 'content://a', 5)).toBe(true);
    });

    test('typing between saveRequest and saveResult stays dirty', () => {
      expect(saveAcked(ack, 'content://a', 6)).toBe(false);
    });

    test('a saveResult for another uri is ignored', () => {
      expect(saveAcked(ack, 'content://b', 5)).toBe(false);
      expect(saveAcked({...ack, ok: false}, 'content://a', 5)).toBe(false);
    });

    test('the page replies with uri + versionId and re-posts its dirty state', () => {
      expect(html).toContain('function saveAcked');
      expect(html).toContain("type: 'text', text: g.model.getValue(), uri: g.uri, versionId: g.version");
      expect(html).toMatch(/saveAcked\(msg, g\.uri, g\.version\)/);
    });
  });

  test('bufferUri renames the streaming buffer after rename / save-as (#25)', () => {
    expect(JSON.parse(encodeHostMessage({type: 'bufferUri', uri: 'content://b'}))).toEqual({
      type: 'bufferUri',
      uri: 'content://b',
    });
    const {html} = require('../../../../scripts/copy-monaco') as {html: string};
    expect(html).toMatch(/msg\.type === 'bufferUri' && typeof msg\.uri === 'string'\) \{\s*\[g\]\.concat\(peers\(g\)\)\.forEach\(function \(h\) \{ h\.uri = msg\.uri; \}\);/);
  });

  test('snippet completions are inserted as snippets, others as plain text', () => {
    const {html} = require('../../../../scripts/copy-monaco') as {html: string};
    expect(html).toContain('insertTextRules: item.snippet ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet : undefined');
  });

  test('HTML script payload round-trips as plain text', () => {
    const evil = '</script><script>alert(1)</script>';
    const inbound = parseWebMessage(JSON.stringify({type: 'text', text: evil}));
    expect(inbound).toEqual({type: 'text', text: evil});
  });

  test('malformed JSON is dropped', () => {
    expect(parseWebMessage('not-json')).toBeNull();
  });

  test('cursor messages parse to line and column', () => {
    expect(parseWebMessage(JSON.stringify({type: 'cursor', line: 12, column: 4}))).toEqual({
      type: 'cursor',
      line: 12,
      column: 4,
    });
  });

  test('find host message encodes without a CDN URL', () => {
    const payload = encodeHostMessage({type: 'find'});
    expect(JSON.parse(payload).type).toBe('find');
    expect(payload.includes('https://')).toBe(false);
  });

  test('goto wrap and font encode without a CDN URL', () => {
    expect(JSON.parse(encodeHostMessage({type: 'goto', line: 10}))).toEqual({type: 'goto', line: 10});
    expect(JSON.parse(encodeHostMessage({type: 'wrap', enabled: true})).enabled).toBe(true);
    const font = encodeHostMessage({type: 'font', size: 14});
    expect(JSON.parse(font).size).toBe(14);
    expect(font.includes('https://')).toBe(false);
    expect(JSON.parse(encodeHostMessage({type: 'replace'})).type).toBe('replace');
  });

  test('v2 host messages encode diagnostics completions breakpoints', () => {
    const marker = {
      severity: 'error' as const,
      line: 1,
      column: 1,
      endLine: 1,
      endColumn: 5,
      message: 'oops',
      source: 'ts',
    };
    const diagnostics = encodeHostMessage({type: 'diagnostics', items: [marker]});
    expect(JSON.parse(diagnostics)).toEqual({type: 'diagnostics', items: [marker]});
    const completion = {label: 'foo', insertText: 'foo', kind: 'function', detail: 'd'};
    const completions = encodeHostMessage({type: 'completions', items: [completion], requestId: 7});
    expect(JSON.parse(completions)).toEqual({type: 'completions', items: [completion], requestId: 7});
    const breakpoints = encodeHostMessage({type: 'breakpoints', lines: [3, 9]});
    expect(JSON.parse(breakpoints)).toEqual({type: 'breakpoints', lines: [3, 9]});
    expect(diagnostics.includes('https://')).toBe(false);
  });

  test('v2 web messages parse complete and toggleBreakpoint', () => {
    expect(
      parseWebMessage(
        JSON.stringify({type: 'complete', requestId: 2, position: {line: 4, column: 8}, extra: true}),
      ),
    ).toEqual({type: 'complete', requestId: 2, position: {line: 4, column: 8}});
    const position = {line: 2, column: 5, uri: 'brcode-saf:/w/a.txt', text: 'one\ntwo.', versionId: 7};
    expect(parseWebMessage(JSON.stringify({type: 'complete', requestId: 3, position}))).toEqual({
      type: 'complete',
      requestId: 3,
      position,
    });
    expect(
      parseWebMessage(JSON.stringify({type: 'complete', requestId: 4, position: {line: 1, column: 1, text: 5, versionId: 1.5}})),
    ).toEqual({type: 'complete', requestId: 4, position: {line: 1, column: 1}});
    expect(parseWebMessage(JSON.stringify({type: 'toggleBreakpoint', line: 3, foo: 1}))).toEqual({
      type: 'toggleBreakpoint',
      line: 3,
    });
  });

  test('unknown web message types are ignored', () => {
    expect(parseWebMessage(JSON.stringify({type: 'hover'}))).toBeNull();
    expect(parseWebMessage(JSON.stringify({type: 'complete', requestId: 1}))).toBeNull();
    expect(parseWebMessage(JSON.stringify({type: 'toggleBreakpoint'}))).toBeNull();
  });

  test('existing load cursor dirty still parse', () => {
    expect(parseWebMessage(JSON.stringify({type: 'ready'}))).toEqual({type: 'ready'});
    expect(parseWebMessage(JSON.stringify({type: 'dirty', dirty: true}))).toEqual({
      type: 'dirty',
      dirty: true,
    });
    const load = encodeHostMessage({type: 'load', text: 'abc'});
    expect(JSON.parse(load)).toEqual({type: 'load', text: 'abc'});
    expect(parseWebMessage(JSON.stringify({type: 'cursor', line: 1, column: 1}))).toEqual({
      type: 'cursor',
      line: 1,
      column: 1,
    });
  });

  test('bufferText carries uri, text and an integer versionId', () => {
    const raw = {type: 'bufferText', uri: 'content://a', text: 'x', versionId: 3};
    expect(parseWebMessage(JSON.stringify(raw))).toEqual(raw);
    expect(parseWebMessage(JSON.stringify({...raw, versionId: 1.5}))).toBeNull();
    expect(parseWebMessage(JSON.stringify({...raw, uri: 7}))).toBeNull();
  });

  test('versionIds from a bufferText stream must increase; older ones are dropped', () => {
    const seen: Record<string, number> = {};
    expect(acceptBufferVersion(seen, 'a', 1)).toBe(true);
    expect(acceptBufferVersion(seen, 'a', 2)).toBe(true);
    expect(acceptBufferVersion(seen, 'a', 2)).toBe(false);
    expect(acceptBufferVersion(seen, 'a', 1)).toBe(false);
    expect(acceptBufferVersion(seen, 'b', 1)).toBe(true);
  });

  test('load can name the buffer uri and restore it dirty (additive fields)', () => {
    const load = JSON.parse(
      encodeHostMessage({type: 'load', text: 't', language: 'ts', uri: 'content://a', dirty: true}),
    );
    expect(load).toEqual({type: 'load', text: 't', language: 'ts', uri: 'content://a', dirty: true});
  });

  test('a restored session, an action and goto focus the editor with the keyboard off (R1)', () => {
    const {focusQuietly, html} = require('../../../../scripts/copy-monaco') as {
      focusQuietly: (editor: {focus: () => void}, input: {inputMode?: string}, active: unknown) => void;
      html: string;
    };
    const editor = {focus: jest.fn()};
    const input: {inputMode?: string} = {};
    focusQuietly(editor, input, null);
    expect(input.inputMode).toBe('none');
    expect(editor.focus).toHaveBeenCalledTimes(1);
    // Already focused: a visible keyboard is left alone.
    const typing = {inputMode: ''};
    focusQuietly(editor, typing, typing);
    expect(typing.inputMode).toBe('');
    // load, action and goto; no other path focuses an editor.
    expect(html.match(/focusQuietly\((g\.)?editor, g\.input, document\.activeElement\);/g)).toHaveLength(4);
    expect(html.match(/editor\.focus\(\)/g)).toHaveLength(1);
  });

  test('double-tap mode: a tapCount 2 on the text asks to open a hidden keyboard, not a visible one (R3)', () => {
    const {tapAction, html} = require('../../../../scripts/copy-monaco') as {
      tapAction: (openOn: string, keyboardOff: boolean, tapCount: number, onText: boolean) => string;
      html: string;
    };
    expect(tapAction('doubleTap', true, 1, true)).toBe('place');
    expect(tapAction('doubleTap', true, 2, true)).toBe('open');
    expect(tapAction('doubleTap', true, 2, false)).toBe('place');
    // Keyboard up: a double tap on text closes it, other taps keep it up.
    expect(tapAction('doubleTap', false, 2, true)).toBe('close');
    expect(tapAction('doubleTap', false, 1, true)).toBe('raise');
    expect(tapAction('doubleTap', false, 2, false)).toBe('raise');
    expect(parseWebMessage(JSON.stringify({type: 'closeKeyboard'}))).toEqual({type: 'closeKeyboard'});
    expect(tapAction('singleTap', true, 1, true)).toBe('raise');
    expect(JSON.parse(encodeHostMessage({type: 'openOn', value: 'singleTap'}))).toEqual({type: 'openOn', value: 'singleTap'});
    expect(html).toContain("openOn = msg.value;");
    expect(html).toContain("post({ type: action === 'open' ? 'openKeyboard' : 'closeKeyboard' }, g);");
    expect(parseWebMessage(JSON.stringify({type: 'openKeyboard'}))).toEqual({type: 'openKeyboard'});
  });

  test('a single tap that left the keyboard down asks for the tap hint after the double-tap window', () => {
    const {html} = require('../../../../scripts/copy-monaco') as {html: string};
    expect(html).toContain("post({ type: 'tapHint', y: y }, g); }, TAP_HINT_DELAY_MS);");
    expect(html).toContain('clearTimeout(tapHintTimer);');
    expect(parseWebMessage(JSON.stringify({type: 'tapHint', y: 120}))).toEqual({type: 'tapHint', y: 120});
    expect(parseWebMessage(JSON.stringify({type: 'tapHint', y: 'x'}))).toBeNull();
  });

  test('keyboard message: the page keeps the focus and switches inputmode; a tap switches it back on', () => {
    expect(JSON.parse(encodeHostMessage({type: 'keyboard', allowed: false}))).toEqual({type: 'keyboard', allowed: false});
    const {html} = require('../../../../scripts/copy-monaco') as {html: string};
    expect(html).toContain("h.input.inputMode = msg.allowed ? '' : 'none';");
    expect(html).toContain("ta.inputMode = ''; ta.blur(); ta.focus(); refocusing = false;");
    expect(html).toMatch(/msg\.allowed && !msg\.passive\) \{[^}]*g\.input\.blur\(\); g\.input\.focus\(\);[^}]*post\(\{ type: 'keyboardAllowed' \}, g\);/);
    expect(parseWebMessage(JSON.stringify({type: 'keyboardAllowed'}))).toEqual({type: 'keyboardAllowed'});
    expect(html).not.toContain('document.activeElement.blur()');
  });

  test('requestFocus (tap without Android focus) parses; extra fields are dropped', () => {
    expect(parseWebMessage(JSON.stringify({type: 'requestFocus', x: 1}))).toEqual({type: 'requestFocus'});
  });

  test('generated editor HTML has no full-size inputarea rule that takes taps (R5)', () => {
    const {html} = require('../../../../scripts/copy-monaco') as {html: string};
    const rules = html.match(/[^{}]*inputarea[^{}]*\{[^}]*\}/g) ?? [];
    for (const rule of rules) {
      const body = rule.replace(/\s/g, '');
      const fullSize = /inset:0|width:100%|height:100%/.test(body);
      expect(fullSize && !body.includes('pointer-events:none')).toBe(false);
    }
    expect(html).toContain('editContext: false');
  });

  test('revealCaret is an additive host message the WebView handles; the host ignores it inbound', () => {
    expect(JSON.parse(encodeHostMessage({type: 'revealCaret'}))).toEqual({type: 'revealCaret'});
    // Host→web only: arriving from the page it is unknown and dropped.
    expect(parseWebMessage(JSON.stringify({type: 'revealCaret'}))).toBeNull();
    expect(parseWebMessage(JSON.stringify({type: 'somethingNew', x: 1}))).toBeNull();
    const {html} = require('../../../../scripts/copy-monaco') as {html: string};
    expect(html).toContain("msg.type === 'revealCaret'");
    expect(html).toContain('revealPositionInCenterIfOutsideViewport');
  });
  describe('extra-keys `key` message (U7)', () => {
    const {applyKey} = require('../../../../scripts/copy-monaco') as {
      applyKey: (editor: {trigger: (...a: unknown[]) => void}, key: unknown) => boolean;
    };
    const run = (key: unknown) => {
      const trigger = jest.fn();
      const handled = applyKey({trigger}, key);
      return {handled, calls: trigger.mock.calls};
    };

    test('is an additive host message the page handles', () => {
      expect(JSON.parse(encodeHostMessage({type: 'key', key: 'Tab'}))).toEqual({type: 'key', key: 'Tab'});
      const {html} = require('../../../../scripts/copy-monaco') as {html: string};
      expect(html).toContain("msg.type === 'key'");
      expect(html).toContain('function applyKey');
      // Gboard's open composition is committed first, or Monaco draws the stale word over the edit.
      expect(html).toMatch(/msg\.type === 'key'\) \{[^}]*g\.input\.blur\(\); g\.input\.focus\(\);/);
    });

    test('Tab runs the tab command (indent or insert at the caret)', () => {
      expect(run('Tab')).toEqual({handled: true, calls: [['keyboard', 'tab', null]]});
    });

    test('arrows run the cursor commands', () => {
      expect(run('ArrowLeft').calls).toEqual([['keyboard', 'cursorLeft', null]]);
      expect(run('ArrowRight').calls).toEqual([['keyboard', 'cursorRight', null]]);
      expect(run('ArrowUp').calls).toEqual([['keyboard', 'cursorUp', null]]);
      expect(run('ArrowDown').calls).toEqual([['keyboard', 'cursorDown', null]]);
    });

    test('Escape closes the suggest and find widgets', () => {
      const ids = run('Escape').calls.map(c => c[1]);
      expect(ids).toEqual(expect.arrayContaining(['hideSuggestWidget', 'closeFindWidget']));
    });

    test('symbols are typed so auto-closing brackets apply', () => {
      expect(run('{').calls).toEqual([['keyboard', 'type', {text: '{'}]]);
      expect(run('\\').calls).toEqual([['keyboard', 'type', {text: '\\'}]]);
    });

    test('unknown key names are ignored (forward compatible)', () => {
      expect(run('F13')).toEqual({handled: false, calls: []});
      expect(run('Hyper+Tab')).toEqual({handled: false, calls: []});
      expect(run(42)).toEqual({handled: false, calls: []});
      expect(run('toString')).toEqual({handled: false, calls: []});
    });
  });

  describe('A1 editor model messages', () => {
    const sel = {startLine: 1, startColumn: 2, endLine: 3, endColumn: 4};

    test('selection parses with an optional visible range; bad ranges are dropped', () => {
      expect(parseWebMessage(JSON.stringify({type: 'selection', selection: sel, visibleRange: sel}))).toEqual({
        type: 'selection',
        selection: sel,
        visibleRange: sel,
      });
      expect(parseWebMessage(JSON.stringify({type: 'selection', selection: sel}))).toEqual({type: 'selection', selection: sel});
      expect(parseWebMessage(JSON.stringify({type: 'selection', selection: {...sel, endLine: 0}}))).toBeNull();
      expect(parseWebMessage(JSON.stringify({type: 'selection'}))).toBeNull();
    });

    test('feature requests parse for the known names with an integer handle; the rest is dropped', () => {
      const args = {handle: 3, uri: 'brcode-saf:/w/a.ts', line: 1, column: 2, options: {tabSize: 2, insertSpaces: true}};
      expect(parseWebMessage(JSON.stringify({type: 'feature', requestId: 5, name: 'provideDocumentFormattingEdits', args}))).toEqual({
        type: 'feature',
        requestId: 5,
        name: 'provideDocumentFormattingEdits',
        args,
      });
      for (const name of ['provideCodeActions', 'applyCodeAction', 'releaseCodeActions', 'provideReferences', 'provideDocumentHighlights', 'provideDocumentSymbols', 'provideFoldingRanges', 'provideDocumentLinks', 'provideInlayHints', 'provideCodeLenses', 'resolveCodeLens', 'runCodeLens', 'releaseCodeLenses', 'provideSelectionRanges', 'provideInlineCompletions', 'runInlineCompletion', 'releaseInlineCompletions', 'provideDocumentSemanticTokens']) {
        expect(parseWebMessage(JSON.stringify({type: 'feature', requestId: 5, name, args}))).toMatchObject({type: 'feature', name});
      }
      expect(parseWebMessage(JSON.stringify({type: 'feature', requestId: 5, name: 'executeContributedCommand', args}))).toBeNull();
      expect(parseWebMessage(JSON.stringify({type: 'feature', requestId: 5, name: 'provideRenameEdits', args: {handle: 'x'}}))).toBeNull();
      expect(parseWebMessage(JSON.stringify({type: 'feature', name: 'provideRenameEdits', args}))).toBeNull();
    });

    test('providers and featureResult encode for the page, which registers and answers from them', () => {
      const items = [{handle: 1, kind: 'signatureHelp' as const, languages: ['typescript'], triggers: ['('], retriggers: [',']}];
      expect(JSON.parse(encodeHostMessage({type: 'providers', items}))).toEqual({type: 'providers', items});
      expect(JSON.parse(encodeHostMessage({type: 'featureResult', requestId: 5, result: null}))).toEqual({type: 'featureResult', requestId: 5, result: null});
      const {html} = require('../../../../scripts/copy-monaco') as {html: string};
      for (const register of ['registerDocumentFormattingEditProvider', 'registerDocumentRangeFormattingEditProvider', 'registerOnTypeFormattingEditProvider', 'registerRenameProvider', 'registerSignatureHelpProvider', 'registerCodeActionProvider', 'registerReferenceProvider', 'registerDocumentHighlightProvider', 'registerDocumentSymbolProvider', 'registerFoldingRangeProvider', 'registerLinkProvider', 'registerInlayHintsProvider', 'registerCodeLensProvider', 'registerSelectionRangeProvider', 'registerInlineCompletionsProvider', 'registerDocumentSemanticTokensProvider']) {
        expect(html).toContain(`monaco.languages.${register}`);
      }
      // A code action only names itself: the host applies its edit and runs its command.
      expect(html).toContain("monaco.editor.registerCommand('brcode.codeAction'");
      expect(html).toContain("hostFeature(null, 'applyCodeAction'");
      expect(html).toContain("hostFeature(m, 'releaseCodeActions'");
      // A code lens only names itself: the host runs its command.
      expect(html).toContain("monaco.editor.registerCommand('brcode.codeLens'");
      // A finger tap on a lens is replayed as the mouse press Monaco runs lenses on.
      expect(html).toContain("lens.closest('.codelens-decoration a')");
      expect(html).toContain("hostFeature(null, 'runCodeLens'");
      expect(html).toContain("hostFeature(m, 'resolveCodeLens'");
      expect(html).toContain("hostFeature(m, 'releaseCodeLenses'");
      // Ghost text only names an item: the host runs its accept command.
      expect(html).toContain("monaco.editor.registerCommand('brcode.inlineCompletion'");
      expect(html).toContain("hostFeature(null, 'runInlineCompletion'");
      expect(html).toContain("hostFeature(null, 'releaseInlineCompletions'");
      expect(html).toContain("hostFeature(m, 'provideDocumentSemanticTokens'");
      expect(html).toContain("'semanticHighlighting.enabled': true");
      expect(html).toContain("msg.type === 'providers'");
      expect(html).toContain("msg.type === 'featureResult'");
    });

    test('codeActions: the request encodes for the page, the reply parses and drops malformed items', () => {
      expect(JSON.parse(encodeHostMessage({type: 'codeActions', only: 'quickfix', requestId: 3}))).toEqual({type: 'codeActions', only: 'quickfix', requestId: 3});
      const good = {title: 'Fix it', kind: 'quickfix', isPreferred: true, handle: 1, cacheId: 2, index: 0};
      const reply = {type: 'codeActions', requestId: 3, items: [good, {title: 'no handle', cacheId: 2, index: 1}, null]};
      expect(parseWebMessage(JSON.stringify(reply))).toEqual({type: 'codeActions', requestId: 3, items: [good]});
      expect(parseWebMessage(JSON.stringify({type: 'codeActions', items: []}))).toBeNull();
      expect(parseWebMessage(JSON.stringify({type: 'codeActions', requestId: 3}))).toBeNull();
      const {html} = require('../../../../scripts/copy-monaco') as {html: string};
      expect(html).toContain("msg.type === 'codeActions'");
      expect(html).toContain("post({ type: 'codeActions'");
    });

    test('the page handles applyEdits as one undoable edit and setSelection with reveal', () => {
      const {html} = require('../../../../scripts/copy-monaco') as {html: string};
      expect(JSON.parse(encodeHostMessage({type: 'applyEdits', edits: [{range: sel, text: 'x'}]})).edits).toHaveLength(1);
      expect(html).toMatch(/msg\.type === 'applyEdits'[^]*pushUndoStop[^]*executeEdits[^]*pushUndoStop/);
      expect(html).toMatch(/msg\.type === 'setSelection'[^]*revealRangeInCenterIfOutsideViewport/);
      expect(html).toContain('onDidChangeCursorSelection');
    });

    test('the page draws extension decorations as one collection with injected classes and text', () => {
      const {html} = require('../../../../scripts/copy-monaco') as {html: string};
      const items = [{key: 'k', options: {isWholeLine: true}, ranges: [{range: sel}]}];
      expect(JSON.parse(encodeHostMessage({type: 'decorations', items})).items).toEqual(items);
      expect(html).toMatch(/msg\.type === 'decorations' && Array\.isArray\(msg\.items\)\) \{\s*updateExtensionDecorations\(g, msg\.items\);/);
      expect(html).toMatch(/function updateExtensionDecorations[^]*isWholeLine: o\.isWholeLine === true[^]*g\.decorations\.set\(all\)/);
      expect(html).toContain('createDecorationsCollection');
      expect(html).toContain('inlineClassName');
      expect(html).toContain("lower.indexOf('url') !== -1");
    });

    test('reloading the same document re-applies the decorations that setValue dropped', () => {
      const {html} = require('../../../../scripts/copy-monaco') as {html: string};
      expect(html).toMatch(/var sameDocument = msg\.uri === g\.uri;[^]*model\.setValue\([^]*if \(sameDocument\) \{ updateExtensionDecorations\(g, lastDecorationItems\); \}/);
    });
  });

  describe('split editor groups', () => {
    test('a host message round-trips its group, and without one the group is absent (group 0)', () => {
      expect(JSON.parse(encodeHostMessage({type: 'load', text: 'x', group: 1}))).toEqual({type: 'load', text: 'x', group: 1});
      expect(JSON.parse(encodeHostMessage({type: 'load', text: 'x'}))).toEqual({type: 'load', text: 'x'});
      expect(JSON.parse(encodeHostMessage({type: 'split', enabled: true, fraction: 0.4, keep: 1}))).toEqual({
        type: 'split',
        enabled: true,
        fraction: 0.4,
        keep: 1,
      });
    });

    test('page events parse with the group they came from', () => {
      expect(parseWebMessage(JSON.stringify({type: 'dirty', dirty: true, group: 1}))).toEqual({type: 'dirty', dirty: true, group: 1});
      expect(parseWebMessage(JSON.stringify({type: 'dirty', dirty: true, group: 0}))).toEqual({type: 'dirty', dirty: true, group: 0});
      expect(parseWebMessage(JSON.stringify({type: 'dirty', dirty: true}))).toEqual({type: 'dirty', dirty: true});
      expect(parseWebMessage(JSON.stringify({type: 'cursor', line: 2, column: 3, group: 1}))).toEqual({type: 'cursor', line: 2, column: 3, group: 1});
      expect(parseWebMessage(JSON.stringify({type: 'bufferText', uri: 'u', text: 't', versionId: 2, group: 1}))).toEqual({
        type: 'bufferText',
        uri: 'u',
        text: 't',
        versionId: 2,
        group: 1,
      });
      expect(parseWebMessage(JSON.stringify({type: 'text', text: 'b', uri: 'u', versionId: 4, group: 1}))).toEqual({
        type: 'text',
        text: 'b',
        uri: 'u',
        versionId: 4,
        group: 1,
      });
    });

    test('an invalid group is dropped, not guessed', () => {
      expect(parseWebMessage(JSON.stringify({type: 'dirty', dirty: false, group: 2}))).toEqual({type: 'dirty', dirty: false});
      expect(parseWebMessage(JSON.stringify({type: 'dirty', dirty: false, group: '1'}))).toEqual({type: 'dirty', dirty: false});
    });

    test('focusGroup needs a valid group', () => {
      expect(parseWebMessage(JSON.stringify({type: 'focusGroup', group: 1}))).toEqual({type: 'focusGroup', group: 1});
      expect(parseWebMessage(JSON.stringify({type: 'focusGroup', group: 0}))).toEqual({type: 'focusGroup', group: 0});
      expect(parseWebMessage(JSON.stringify({type: 'focusGroup'}))).toBeNull();
      expect(parseWebMessage(JSON.stringify({type: 'focusGroup', group: 5}))).toBeNull();
    });

    test('the save ack travels with its group', () => {
      expect(JSON.parse(encodeHostMessage({type: 'saveResult', ok: true, uri: 'u', versionId: 1, group: 1}))).toEqual({
        type: 'saveResult',
        ok: true,
        uri: 'u',
        versionId: 1,
        group: 1,
      });
    });
  });

  test('theme message: the host sends vs or vs-dark and the page applies it to every editor', () => {
    expect(JSON.parse(encodeHostMessage({type: 'theme', theme: 'vs'}))).toEqual({type: 'theme', theme: 'vs'});
    expect(JSON.parse(encodeHostMessage({type: 'theme', theme: 'vs-dark'}))).toEqual({type: 'theme', theme: 'vs-dark'});
    const {html} = require('../../../../scripts/copy-monaco') as {html: string};
    expect(html).toMatch(/msg\.type === 'theme' && \(msg\.theme === 'vs' \|\| msg\.theme === 'vs-dark'\)\) \{[^}]*editorTheme = msg\.theme;[^}]*monaco\.editor\.setTheme\(editorTheme\)/);
    expect(html).toContain("var editorTheme = window.brcodeTheme === 'vs' ? 'vs' : 'vs-dark';");
    expect(html).toContain('theme: editorTheme,');
    expect(html).not.toMatch(/theme: 'vs-dark',\s*automaticLayout: true,\s*readOnly/);
  });
});

describe('selection toolbar and handles', () => {
  test('selectionMenu and selectionText are parsed; a malformed menu is dropped', () => {
    const menu = {type: 'selectionMenu', top: 1, bottom: 2, hasSelection: true, actions: [{id: 'a', label: 'A'}]};
    expect(parseWebMessage(JSON.stringify({...menu, group: 1}))).toEqual({...menu, group: 1});
    expect(parseWebMessage(JSON.stringify({...menu, actions: [{id: 1}]}))).toEqual({...menu, actions: []});
    expect(parseWebMessage(JSON.stringify({...menu, top: 'x'}))).toBeNull();
    expect(parseWebMessage(JSON.stringify({type: 'selectionMenu', hide: true}))).toEqual({type: 'selectionMenu', hide: true});
    expect(parseWebMessage(JSON.stringify({type: 'selectionText', text: 't', cut: true}))).toEqual({type: 'selectionText', text: 't', cut: true});
    expect(JSON.parse(encodeHostMessage({type: 'insertText', text: 't'}))).toEqual({type: 'insertText', text: 't'});
  });

  test('the page replaces the Monaco context menu', () => {
    const {html} = require('../../../../scripts/copy-monaco') as {html: string};
    expect(html).toContain('contextmenu: false');
  });

  // Runs the generated page against a small Monaco stub: one line, 10 px per column.
  function startPage() {
    const {html} = require('../../../../scripts/copy-monaco') as {html: string};
    const script = html.split('<script>')[2].split('</script>')[0];
    type Handler = (e?: unknown) => void;
    const node = () => {
      const on: Record<string, Handler> = {};
      return {
        on,
        style: {} as Record<string, string>,
        addEventListener: (type: string, cb: Handler) => (on[type] = cb),
        appendChild: () => {},
        setAttribute: () => {},
        getBoundingClientRect: () => ({left: 0, top: 0, height: 400}),
      };
    };
    const created: ReturnType<typeof node>[] = [];
    const els: Record<string, ReturnType<typeof node>> = {};
    const posted: Record<string, unknown>[] = [];
    type Pos = {lineNumber: number; column: number};
    class Selection {
      constructor(private al: number, private ac: number, private bl: number, private bc: number) {}
      isEmpty = () => this.al === this.bl && this.ac === this.bc;
      getStartPosition = () => ({lineNumber: this.al, column: Math.min(this.ac, this.bc)});
      getEndPosition = () => ({lineNumber: this.al, column: Math.max(this.ac, this.bc)});
    }
    let selection = new Selection(1, 1, 1, 1);
    const triggered: unknown[][] = [];
    let changed = () => {};
    const model = {getWordAtPosition: () => ({startColumn: 2, endColumn: 5}), getValueInRange: () => 'abc'};
    const editor = new Proxy(
      {
        input: {addEventListener: () => {}},
        getDomNode: () => ({querySelector: () => ({addEventListener: () => {}})}),
        onDidChangeCursorSelection: (cb: () => void) => (changed = cb),
        getSelection: () => selection,
        setSelection: (next: Selection) => {
          selection = next;
          changed();
        },
        getTargetAtClientPoint: (x: number) => ({position: {lineNumber: 1, column: Math.round(x / 10)}}),
        getScrolledVisiblePosition: (p: Pos) => ({left: p.column * 10, top: 100, height: 18}),
        getVisibleRanges: () => [],
        getAction: (id: string) => (id === 'editor.action.rename' ? {id, label: 'Rename Symbol', isSupported: () => true} : null),
        trigger: (...args: unknown[]) => triggered.push(args),
      } as Record<string, unknown>,
      {get: (target, key: string) => target[key] ?? (() => ({set: () => {}}))},
    );
    const noop = () => {};
    const monaco = {
      editor: {createModel: () => model, create: () => editor, registerCommand: noop, MouseTargetType: {}, setModelLanguage: noop},
      languages: {getLanguages: () => [], CompletionItemKind: {}},
      KeyMod: {},
      KeyCode: {},
      Selection,
    };
    let onMessage: Handler = noop;
    const document = {
      getElementById: (id: string) => (els[id] ??= node()),
      createElement: () => {
        const n = node();
        created.push(n);
        return n;
      },
      createTextNode: noop,
      head: {appendChild: noop},
      addEventListener: noop,
      hasFocus: () => true,
      documentElement: {style: {setProperty: noop}},
      activeElement: null,
    };
    const window = {
      ReactNativeWebView: {postMessage: (s: string) => posted.push(JSON.parse(s))},
      addEventListener: (type: string, cb: Handler) => type === 'message' && (onMessage = cb),
    };
    const req = Object.assign((_deps: string[], cb: () => void) => cb(), {config: noop});
    require('vm').runInNewContext(script, {require: req, monaco, window, document, self: {}, setTimeout, clearTimeout});
    const touch = (x: number, y: number) => ({
      touches: [{clientX: x, clientY: y, target: {closest: (s: string) => (s === '.lines-content' ? {} : null)}}],
      preventDefault: noop,
      stopPropagation: noop,
    });
    return {
      ed: els.ed,
      handles: () => created.slice(1),
      posted,
      triggered,
      touch,
      selection: () => selection,
      send: (msg: object) => onMessage({data: JSON.stringify(msg)}),
      menus: () => posted.filter(m => m.type === 'selectionMenu'),
    };
  }

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('a hold selects the word and posts the menu; the lift is not a tap, the next tap ends it', () => {
    const page = startPage();
    page.ed.on.touchstart(page.touch(30, 108));
    jest.advanceTimersByTime(500);
    expect(page.selection().getEndPosition().column).toBe(5);
    expect(page.menus().pop()).toMatchObject({top: 100, bottom: 118, hasSelection: true, actions: [{id: 'editor.action.rename', label: 'Rename Symbol'}]});
    const stopPropagation = jest.fn();
    page.ed.on['-monaco-gesturetap']({tapCount: 1, stopPropagation});
    expect(stopPropagation).toHaveBeenCalled();
    page.ed.on.touchstart(page.touch(30, 108));
    page.ed.on.touchend();
    page.ed.on['-monaco-gesturetap']({tapCount: 1, stopPropagation, pageY: 0});
    expect(page.menus().pop()).toMatchObject({hide: true});
  });

  test('a moving finger scrolls instead of selecting', () => {
    const page = startPage();
    page.ed.on.touchstart(page.touch(30, 108));
    page.ed.on.touchmove(page.touch(30, 140));
    jest.advanceTimersByTime(600);
    expect(page.menus()).toEqual([]);
  });

  test('dragging the end handle moves that end and keeps the other', () => {
    const page = startPage();
    page.ed.on.touchstart(page.touch(30, 108));
    jest.advanceTimersByTime(500);
    const end = page.handles()[1];
    expect(end.style).toMatchObject({display: 'block', left: '40px', top: '118px'});
    end.on.touchstart(page.touch(50, 130));
    end.on.touchmove(page.touch(90, 130));
    end.on.touchend(page.touch(90, 130));
    expect([page.selection().getStartPosition().column, page.selection().getEndPosition().column]).toEqual([2, 9]);
    expect(page.menus().pop()).toMatchObject({hasSelection: true});
  });

  test('the page returns the selected text and pastes without typing it', () => {
    const page = startPage();
    page.send({type: 'getSelectionText', cut: true});
    expect(page.posted.pop()).toMatchObject({type: 'selectionText', text: 'abc', cut: true});
    page.send({type: 'insertText', text: '('});
    expect(page.triggered.pop()).toEqual(['keyboard', 'paste', {text: '('}]);
  });
});

test('selection: a quick tap after a hold is not a double tap; a new hold clears the other group; a drag through the anchor keeps going', () => {
  const {html} = require('../../../../scripts/copy-monaco') as {html: string};
  expect(html).toContain('var tapCount = e.tapCount === 2 && Date.now() - holdLiftAt < 450 ? 1 : e.tapCount;');
  expect(html).toMatch(/function showMenu\(g, position\) \{\s*\/\/[^\n]*\n\s*endMenu\(\);/);
  expect(html).toContain('if (editor.getSelection().isEmpty() && !dragging) { endMenu(); }');
});
