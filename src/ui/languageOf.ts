/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

const LANG: Record<string, string> = {
  py: 'python',
  pyw: 'python',
  html: 'html',
  htm: 'html',
  css: 'css',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  json: 'json',
  md: 'markdown',
  rs: 'rust',
  go: 'go',
  kt: 'kotlin',
  java: 'java',
  xml: 'xml',
  sh: 'shell',
  bash: 'shell',
  yml: 'yaml',
  yaml: 'yaml',
};

export function languageOf(name: string): string {
  const i = name.lastIndexOf('.');
  if (i < 0 || i === name.length - 1) {
    return 'plaintext';
  }
  return LANG[name.slice(i + 1).toLowerCase()] ?? 'plaintext';
}

export function languageLabel(id: string): string {
  if (id === 'plaintext') {
    return 'Plain Text';
  }
  return id.charAt(0).toUpperCase() + id.slice(1);
}
