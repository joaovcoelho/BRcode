/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {
  checkPack,
  compareBrcodeVersion,
  installRuntimePack,
  parsePackManifest,
  type PackManifestDTO,
} from '../packs';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const APP = 'v0.80';

function manifest(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    contract: 1,
    id: 'python-packages',
    kind: 'packages',
    version: '1',
    minBrcode: 'v0.80',
    abi: 'arm64-v8a',
    python: 'cp314',
    packages: [{name: 'numpy', version: '2.0.0', sha256: HASH_A, license: 'BSD-3-Clause', source: 'pypi'}],
    ...over,
  };
}

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return (e as {code?: string}).code;
  }
  return undefined;
}

describe('packs', () => {
  it('a valid packages manifest parses', () => {
    const out = parsePackManifest(manifest({extra: 'dropped'}), APP);
    expect(out).toEqual({
      contract: 1,
      id: 'python-packages',
      kind: 'packages',
      version: '1',
      minBrcode: 'v0.80',
      abi: 'arm64-v8a',
      python: 'cp314',
      packages: [{name: 'numpy', version: '2.0.0', sha256: HASH_A, license: 'BSD-3-Clause', source: 'pypi'}],
    });
    expect('extra' in out).toBe(false);
  });

  it('a valid runtime manifest parses and installing it is not supported', () => {
    const out = parsePackManifest(manifest({kind: 'runtime', id: 'python-3.15', python: 'cp315', node: '137'}), APP);
    expect(out.kind).toBe('runtime');
    expect(out.node).toBe('137');
    expect(codeOf(() => installRuntimePack(out))).toBe('NotSupported');
  });

  it('an unknown contract, kind or abi is rejected with its code', () => {
    expect(codeOf(() => parsePackManifest(manifest({contract: 2}), APP))).toBe('BadContract');
    expect(codeOf(() => parsePackManifest(manifest({kind: 'other'}), APP))).toBe('BadKind');
    expect(codeOf(() => parsePackManifest(manifest({abi: 'x86_64'}), APP))).toBe('BadAbi');
  });

  it('a manifest that needs a newer BRcode is rejected', () => {
    expect(codeOf(() => parsePackManifest(manifest({minBrcode: 'v0.81'}), APP))).toBe('TooNew');
    expect(codeOf(() => parsePackManifest(manifest({minBrcode: '1.00'}), APP))).toBe('TooNew');
    expect(parsePackManifest(manifest({minBrcode: 'v0.79'}), APP).minBrcode).toBe('v0.79');
    expect(compareBrcodeVersion('0.80-FULL', 'v0.80')).toBe(0);
  });

  it('a package without sha256, license or source is rejected', () => {
    const base = {name: 'numpy', version: '2.0.0', sha256: HASH_A, license: 'MIT', source: 'pypi'};
    for (const field of ['sha256', 'license', 'source']) {
      const pkg: Record<string, unknown> = {...base};
      delete pkg[field];
      expect(codeOf(() => parsePackManifest(manifest({packages: [pkg]}), APP))).toBe('BadPackage');
    }
  });

  it('a bad version string is rejected', () => {
    expect(codeOf(() => compareBrcodeVersion('1.133.0-r1', APP))).toBe('BadVersion');
  });

  it('checkPack passes matching hashes and fails on a mismatch', async () => {
    const m = parsePackManifest(
      manifest({
        packages: [
          {name: 'a', version: '1', sha256: HASH_A, license: 'MIT', source: 's'},
          {name: 'b', version: '1', sha256: HASH_B, license: 'MIT', source: 's'},
        ],
      }),
      APP,
    ) as PackManifestDTO;
    const hashes: Record<string, string> = {a: HASH_A, b: HASH_B.toUpperCase()};
    await expect(checkPack(m, async p => hashes[p.name])).resolves.toBeUndefined();
    hashes.b = HASH_A;
    await expect(checkPack(m, async p => hashes[p.name])).rejects.toMatchObject({code: 'Sha256Mismatch'});
  });
});
