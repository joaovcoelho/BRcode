/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

/** The tab title of BRcode's guide for agents. */
export const GUIDE_NAME = 'BRcode Guide';

const LANG:Record<string, string> = {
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
  markdown: 'markdown',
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
  if (name === GUIDE_NAME) {
    return 'markdown'; // its tab has a title, not a file name
  }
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
