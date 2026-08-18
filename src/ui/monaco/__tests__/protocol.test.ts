/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {encodeHostMessage, parseWebMessage} from '../protocol';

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

  test('URI field in a WebView save payload is ignored', () => {
    const inbound = parseWebMessage(
      JSON.stringify({type: 'text', text: 'body', uri: 'content://evil'}),
    );
    expect(inbound).toEqual({type: 'text', text: 'body'});
    expect(inbound && 'uri' in inbound).toBe(false);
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
});
