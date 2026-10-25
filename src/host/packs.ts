/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// U21: the pack manifest contract (C-PACK). Every native pack and every later runtime pack carries one
// manifest; BRcode parses it and checks each file's sha256 before it uses the pack (fail closed).
// A runtime pack (for example another Python version) parses now; installing one is not supported yet.

import {APP_VERSION} from './version';

export {APP_VERSION};

export type PackKind = 'packages' | 'runtime';
export type PackPackageDTO = {name: string; version: string; sha256: string; license: string; source: string};
export type PackManifestDTO = {
  contract: 1;
  id: string;
  kind: PackKind;
  version: string;
  minBrcode: string;
  abi: 'arm64-v8a';
  python?: string; // e.g. cp314
  node?: string; // Node module ABI, e.g. 137
  packages: PackPackageDTO[];
};
export type PackErrorCode =
  | 'BadContract'
  | 'BadKind'
  | 'BadAbi'
  | 'TooNew'
  | 'BadPackage'
  | 'BadVersion'
  | 'Sha256Mismatch'
  | 'NotSupported';

export function packError(code: PackErrorCode, message: string): Error & {code: PackErrorCode} {
  const err = new Error(message) as Error & {code: PackErrorCode};
  err.name = code;
  err.code = code;
  return err;
}

// v?<major>.<minor>, optional -FULL or -PLAY flavor suffix (ignored).
const VERSION_RE = /^v?(\d+)\.(\d+)(?:-(?:FULL|PLAY))?$/;

function parseVersion(v: string): number[] {
  const m = VERSION_RE.exec(v);
  if (!m) {
    throw packError('BadVersion', `bad version: ${v}`);
  }
  return m.slice(1).map(Number);
}

export function compareBrcodeVersion(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  for (let i = 0; i < pa.length; i++) {
    if (pa[i] !== pb[i]) {
      return pa[i] < pb[i] ? -1 : 1;
    }
  }
  return 0;
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0;
}

const SHA256_RE = /^[0-9a-f]{64}$/;

export function parsePackManifest(json: unknown, appVersion: string): PackManifestDTO {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    throw packError('BadContract', 'pack manifest is not an object');
  }
  const m = json as Record<string, unknown>;
  if (m.contract !== 1) {
    throw packError('BadContract', `unknown pack contract: ${String(m.contract)}`);
  }
  if (m.kind !== 'packages' && m.kind !== 'runtime') {
    throw packError('BadKind', `unknown pack kind: ${String(m.kind)}`);
  }
  if (m.abi !== 'arm64-v8a') {
    throw packError('BadAbi', `unsupported pack abi: ${String(m.abi)}`);
  }
  for (const field of ['id', 'version', 'minBrcode'] as const) {
    if (!isNonEmptyString(m[field])) {
      throw packError('BadContract', `pack manifest field ${field} is missing`);
    }
  }
  const minBrcode = m.minBrcode as string;
  if (compareBrcodeVersion(minBrcode, appVersion) > 0) {
    throw packError('TooNew', `pack needs BRcode ${minBrcode}, this is ${appVersion}`);
  }
  if (!Array.isArray(m.packages)) {
    throw packError('BadContract', 'pack manifest field packages is not an array');
  }
  const packages = m.packages.map((raw: unknown, i): PackPackageDTO => {
    const p = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    for (const field of ['name', 'version', 'sha256', 'license', 'source'] as const) {
      if (!isNonEmptyString(p[field])) {
        throw packError('BadPackage', `package ${i}: field ${field} is missing`);
      }
    }
    if (!SHA256_RE.test(p.sha256 as string)) {
      throw packError('BadPackage', `package ${i}: field sha256 is not 64 lowercase hex`);
    }
    return {
      name: p.name as string,
      version: p.version as string,
      sha256: p.sha256 as string,
      license: p.license as string,
      source: p.source as string,
    };
  });
  const out: PackManifestDTO = {
    contract: 1,
    id: m.id as string,
    kind: m.kind,
    version: m.version as string,
    minBrcode,
    abi: 'arm64-v8a',
    packages,
  };
  if (typeof m.python === 'string') {
    out.python = m.python;
  }
  if (typeof m.node === 'string') {
    out.node = m.node;
  }
  return out;
}

export async function checkPack(
  manifest: PackManifestDTO,
  sha256Of: (pkg: PackPackageDTO) => Promise<string>,
): Promise<void> {
  for (const pkg of manifest.packages) {
    const actual = await sha256Of(pkg);
    if (actual.toLowerCase() !== pkg.sha256.toLowerCase()) {
      throw packError('Sha256Mismatch', `sha256 mismatch for ${pkg.name} ${pkg.version}`);
    }
  }
}

export function installRuntimePack(manifest: PackManifestDTO): never {
  void manifest;
  throw packError('NotSupported', 'runtime packs are not supported in BRcode yet');
}
