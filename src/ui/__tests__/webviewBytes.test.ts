/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

import * as vm from 'vm';
import {PARSE_WITH_BYTES, STRINGIFY_WITH_BYTES} from '../webviewBytes';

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
