/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

/**
 * Codicon name → codepoint, only the icons BRcode draws (KTD13). Values come from
 * vendor/vscode/src/vs/base/common/codiconsLibrary.ts; the glyphs ship in
 * assets/fonts/codicon.ttf (copied from monaco-editor by scripts/copy-monaco.js).
 */
export const CODICON = {
  files: 0xeaf0,
  search: 0xea6d,
  'source-control': 0xea68,
  'debug-alt': 0xeb91,
  extensions: 0xeae6,
  window: 0xeb7f,
  'list-tree': 0xeb86,
  'comment-discussion': 0xeac7,
  'layout-panel': 0xebf2,
  'layout-panel-off': 0xec01,
  'chevron-up': 0xeab7,
  'chevron-down': 0xeab4,
  'chevron-left': 0xeab5,
  'chevron-right': 0xeab6,
  menu: 0xeb94,
  play: 0xeb2c,
  terminal: 0xea85,
  keyboard: 0xea65,
  'kebab-vertical': 0xeb10,
  'debug-continue': 0xeacf,
  'debug-stop': 0xead7,
  'new-file': 0xea7f,
  'new-folder': 0xea80,
  'collapse-all': 0xeac5,
  refresh: 0xeb37,
  close: 0xea76,
  'close-all': 0xeac1,
  folder: 0xea83,
  'folder-opened': 0xeaf7,
  file: 0xea7b,
  add: 0xea60,
  remove: 0xeb3b,
  discard: 0xeae2,
  check: 0xeab2,
  info: 0xea74,
  warning: 0xea6c,
  error: 0xea87,
  'arrow-down': 0xea9a,
  'arrow-left': 0xea9b,
  'multiple-windows': 0xeb23,
  'arrow-up': 0xeaa1,
  'settings-gear': 0xeb51,
  trash: 0xea81,
  save: 0xeb4b,
  'go-to-file': 0xea94,
  'case-sensitive': 0xeab1,
  'whole-word': 0xeb7e,
  regex: 0xeb38,
  'clear-all': 0xeabf,
  'expand-all': 0xeb95,
  'search-stop': 0xeb4e,
  replace: 0xeb3d,
  'replace-all': 0xeb3c,
  'preserve-case': 0xeb2e,
  ellipsis: 0xea7c,
  history: 0xea82,
  book: 0xeaa4,
  exclude: 0xeae5,
  'edit-code': 0xec68,
  remote: 0xeb3a,
  key: 0xeb11,
  copy: 0xebcc,
  'desktop-download': 0xea78,
} as const;

export type IconName = keyof typeof CODICON;
