/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import generated from '../host/generated/fileIcons.json';

type Table = {[name: string]: string};
const names: Table = generated.names;
const exts: Table = generated.exts;
const languages: {names: Table; exts: Table; patterns: Table} = generated.languages;
const icons: {[id: string]: (number | string | null)[]} = generated.icons;

const own = (table: Table, key: string): string | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);
const longest = (a: string, b: string) => b.length - a.length;
const patterns = Object.keys(languages.patterns)
  .sort(longest)
  .map(p => [new RegExp(`^${p.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`), languages.patterns[p]] as const);

/** The Seti icon of a file name or path in VS Code's order: whole name, longest extension, then the file's language. */
function iconId(fileName: string): string {
  const name = fileName.slice(fileName.lastIndexOf('/') + 1).toLowerCase();
  const parts = name.split('.');
  const extensions = parts.slice(1).map((_, i) => parts.slice(i + 1).join('.'));
  const byExtension = (table: Table) => extensions.map(ext => own(table, ext)).find(Boolean);
  return own(names, name) ?? byExtension(exts) ?? own(languages.names, name) ?? patterns.find(([p]) => p.test(name))?.[1] ?? byExtension(languages.exts) ?? generated.file;
}

/** `color` is null for an icon that Seti draws in the text's colour. */
export function fileIcon(fileName: string, light: boolean): {glyph: string; color: string | null} {
  const [code, dark, bright] = icons[iconId(fileName)] as [number, string | null, string | null];
  return {glyph: String.fromCharCode(code), color: light ? bright : dark};
}
