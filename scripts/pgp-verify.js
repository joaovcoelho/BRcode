/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/* eslint-disable no-bitwise -- OpenPGP packet headers */
// Checks a detached OpenPGP (RFC 4880, v4, RSA) signature against one pinned key fingerprint, for
// build hosts without gpg (scripts/lib-android-openssl.sh). Expiry and revocation are not read:
// the fingerprint and the tarball's sha256 are pinned by hand.
// Usage: node scripts/pgp-verify.js <keys.asc> <signature.asc> <file> <fingerprint>
const {Buffer} = require('buffer');
const crypto = require('crypto');
const fs = require('fs');

const HASHES = {8: 'sha256', 9: 'sha384', 10: 'sha512'};

function dearmor(text) {
  const blocks = [...text.matchAll(/-----BEGIN PGP [^-]+-----\r?\n([\s\S]*?)-----END PGP [^-]+-----/g)];
  return Buffer.concat(
    blocks.map(([, body]) => {
      const lines = body.split(/\r?\n/);
      const start = lines.indexOf('') + 1; // armor headers end at the first empty line
      return Buffer.from(lines.slice(start).filter(l => !l.startsWith('=')).join(''), 'base64');
    }),
  );
}

function* packets(buf) {
  for (let i = 0; i < buf.length; ) {
    const head = buf[i++];
    let tag;
    let len;
    if (head & 0x40) {
      tag = head & 0x3f;
      const first = buf[i++];
      if (first < 192) {
        len = first;
      } else if (first < 224) {
        len = ((first - 192) << 8) + buf[i++] + 192;
      } else if (first === 255) {
        len = buf.readUInt32BE(i);
        i += 4;
      } else {
        throw new Error('partial packet lengths are not supported');
      }
    } else {
      tag = (head >> 2) & 0x0f;
      const size = 1 << (head & 3);
      if (size > 4) {
        throw new Error('indeterminate packet length');
      }
      len = buf.readUIntBE(i, size);
      i += size;
    }
    yield {tag, body: buf.subarray(i, i + len)};
    i += len;
  }
}

function mpi(buf, at) {
  const bytes = (buf.readUInt16BE(at) + 7) >> 3;
  return {value: buf.subarray(at + 2, at + 2 + bytes), end: at + 2 + bytes};
}

const uint = (n, size) => {
  const b = Buffer.alloc(size);
  b.writeUIntBE(n, 0, size);
  return b;
};

function findKey(keys, fingerprint) {
  for (const {tag, body} of packets(keys)) {
    if ((tag !== 6 && tag !== 14) || body[0] !== 4 || body[5] !== 1) {
      continue;
    }
    const fpr = crypto.createHash('sha1').update(Buffer.from([0x99])).update(uint(body.length, 2)).update(body).digest('hex');
    if (fpr.toUpperCase() !== fingerprint.toUpperCase()) {
      continue;
    }
    const n = mpi(body, 6);
    const e = mpi(body, n.end);
    return {
      size: n.value.length,
      key: crypto.createPublicKey({
        key: {kty: 'RSA', n: n.value.toString('base64url'), e: e.value.toString('base64url')},
        format: 'jwk',
      }),
    };
  }
  throw new Error(`no RSA key ${fingerprint} in the key file`);
}

/** True when one signature in `signatureText` over `data` is by the key with `fingerprint`. */
function verify(keysText, signatureText, data, fingerprint) {
  const {key, size} = findKey(dearmor(keysText), fingerprint);
  for (const {tag, body} of packets(dearmor(signatureText))) {
    // v4 signature of a binary document, RSA.
    if (tag !== 2 || body[0] !== 4 || body[1] !== 0 || body[2] !== 1 || !HASHES[body[3]]) {
      continue;
    }
    const hashedEnd = 6 + body.readUInt16BE(4);
    const unhashedEnd = hashedEnd + 2 + body.readUInt16BE(hashedEnd);
    const sig = mpi(body, unhashedEnd + 2).value;
    const signed = Buffer.concat([data, body.subarray(0, hashedEnd), Buffer.from([4, 0xff]), uint(hashedEnd, 4)]);
    const padded = Buffer.concat([Buffer.alloc(size - sig.length), sig]);
    if (crypto.verify(HASHES[body[3]], signed, key, padded)) {
      return true;
    }
  }
  return false;
}

module.exports = {verify};

if (require.main === module) {
  const [keys, signature, file, fingerprint] = process.argv.slice(2);
  let ok = false;
  try {
    ok = verify(fs.readFileSync(keys, 'utf8'), fs.readFileSync(signature, 'utf8'), fs.readFileSync(file), fingerprint);
  } catch (err) {
    console.error(`pgp-verify: ${err.message}`);
  }
  if (!ok) {
    process.exit(1);
  }
  console.log(`pgp-verify: good signature from ${fingerprint}`);
}
