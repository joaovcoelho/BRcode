/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

import * as vm from 'vm';
import {DELIVER_WITH_BYTES, PARSE_WITH_BYTES, STRINGIFY_WITH_BYTES} from '../webviewBytes';

const page = () => {
  const context = vm.createContext({atob, btoa});
  vm.runInContext('window = globalThis', context);
  return (js: string) => vm.runInContext(js, context);
};
const roundTrip = `(m => ${PARSE_WITH_BYTES}(${STRINGIFY_WITH_BYTES}(m)))`;

test('a message without bytes is plain JSON', () => {
  expect(page()(`${STRINGIFY_WITH_BYTES}({a: [1, null, 'x']})`)).toBe('{"a":[1,null,"x"]}');
});

test('buffers and every typed array keep their type, offset and values', () => {
  const run = page();
  expect(run(`${roundTrip}(new Uint8Array([1, 2, 3]).buffer).byteLength`)).toBe(3);
  for (const type of ['Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array', 'Int32Array', 'Uint32Array', 'Float32Array', 'Float64Array']) {
    expect(run(`var r = ${roundTrip}({v: new ${type}([9, 1, 2]).subarray(1)}).v; r.constructor.name + ' ' + r.byteOffset / r.BYTES_PER_ELEMENT + ' ' + Array.from(r).join()`)).toBe(`${type} 1 1,2`);
  }
  expect(run(`String(${roundTrip}(new BigInt64Array([-5n]))[0])`)).toBe('-5');
});

test('two views of one buffer still share it', () => {
  expect(page()(`var b = new ArrayBuffer(4); var r = ${roundTrip}([new Uint8Array(b), new Uint8Array(b, 2)]); r[0][2] = 7; r[1][0]`)).toBe(7);
});

test('a buffer larger than one encoding step survives', () => {
  expect(page()(`var u = new Uint8Array(100000).map((_, i) => i % 251); var r = ${roundTrip}(u); r.length + ' ' + r.every((x, i) => x === i % 251)`)).toBe('100000 true');
});

test('buffers left as files are fetched from the page\'s own address, and later messages wait their turn', async () => {
  const posted: any[] = [];
  const answers: Array<() => void> = [];
  const asked: string[] = [];
  const context = vm.createContext({
    atob, URL, posted,
    location: {href: 'http://localhost/h1/index.html', origin: 'http://localhost'},
    postMessage: (m: unknown) => posted.push(m),
    fetch: (url: URL) => {
      asked.push(String(url));
      return new Promise(resolve => answers.push(() => resolve({ok: !String(url).endsWith('gone'), status: 403, arrayBuffer: async () => new Uint8Array([7, 8, 9]).buffer})));
    },
    console: {error: (text: string) => posted.push(text)},
  });
  vm.runInContext('window = globalThis', context);
  const deliver = (message: object) => vm.runInContext(`${DELIVER_WITH_BYTES}(${JSON.stringify(JSON.stringify(message))})`, context);
  const ref = (index: number, extra: object) => ({$$vscode_array_buffer_reference$$: true, index, view: {type: 2, byteOffset: 1, byteLength: 2}, ...extra});
  deliver({n: 'first', a: ref(0, {token: 'abc'}), b: ref(0, {})});
  deliver({n: 'lost', a: ref(0, {token: 'gone'})});
  deliver({n: 'last'});
  expect(posted).toEqual([]);
  expect(asked).toEqual(['http://localhost/h1/bytes/abc', 'http://localhost/h1/bytes/gone']);
  answers.reverse().forEach(answer => answer());
  await new Promise(r => setTimeout(r, 20));
  expect(posted.map(m => m.n ?? m)).toEqual(['first', 'BRcode: a message to this page was lost: bytes 403', 'last']);
  expect([Array.from(posted[0].a), Array.from(posted[0].b)]).toEqual([[8, 9], [8, 9]]);
  expect(vm.runInContext('window.brcodeHeld', context)).toBeNull();
  deliver({n: 'at once'});
  expect(posted.at(-1).n).toBe('at once');
});
