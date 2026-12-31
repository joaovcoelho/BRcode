/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/* eslint-disable no-bitwise -- OpenPGP packet headers */
/** @jest-environment node */
const {Buffer} = require('buffer');
const crypto = require('crypto');
const {verify} = require('../pgp-verify');

const uint = (n, size) => {
  const b = Buffer.alloc(size);
  b.writeUIntBE(n, 0, size);
  return b;
};
const mpi = buf => Buffer.concat([uint(buf.length * 8 - Math.clz32(buf[0]) + 24, 2), buf]);
const packet = (tag, body) => Buffer.concat([Buffer.from([0xc0 | tag, 0xff]), uint(body.length, 4), body]);
const armor = data => `-----BEGIN PGP X-----\n\n${data.toString('base64')}\n=AAAA\n-----END PGP X-----\n`;

const {publicKey, privateKey} = crypto.generateKeyPairSync('rsa', {modulusLength: 2048});
const jwk = publicKey.export({format: 'jwk'});
const keyBody = Buffer.concat([
  Buffer.from([4, 0, 0, 0, 0, 1]),
  mpi(Buffer.from(jwk.n, 'base64url')),
  mpi(Buffer.from(jwk.e, 'base64url')),
]);
const fingerprint = crypto
  .createHash('sha1')
  .update(Buffer.from([0x99]))
  .update(uint(keyBody.length, 2))
  .update(keyBody)
  .digest('hex');
const keys = armor(packet(6, keyBody));

function sign(data) {
  const head = Buffer.from([4, 0, 1, 10, 0, 0]);
  const signed = Buffer.concat([data, head, Buffer.from([4, 0xff]), uint(head.length, 4)]);
  const sig = crypto.sign('sha512', signed, privateKey);
  return armor(packet(2, Buffer.concat([head, Buffer.from([0, 0, 0, 0]), mpi(sig)])));
}

const data = Buffer.from('release tarball');

test('accepts the signature of the pinned key', () => {
  expect(verify(keys, sign(data), data, fingerprint.toUpperCase())).toBe(true);
});

test('rejects changed data', () => {
  expect(verify(keys, sign(data), Buffer.from('release tarbalL'), fingerprint)).toBe(false);
});

test('rejects a key that is not the pinned one', () => {
  expect(() => verify(keys, sign(data), data, '0'.repeat(40))).toThrow('no RSA key');
});
