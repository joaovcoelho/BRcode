/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// Which SSH files the editor may open and save: the configuration file, the files it includes,
// known_hosts and public keys. Never a private key.

let included = new Set<string>();

/** The files the configuration includes, as ssh.ts last read them; none of them holds a private key. */
export function allowIncluded(files: string[]): void {
  included = new Set(files);
}

export const sshEditorFile =
  (dir: string) =>
  (abs: string): boolean =>
    included.has(abs) || (abs.startsWith(`${dir}/`) && /^(config|known_hosts|[^/]+\.pub)$/.test(abs.slice(dir.length + 1)));
