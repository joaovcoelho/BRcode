/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import fs from 'fs';
import path from 'path';
import {TREE} from '../treeValues';

const VS = path.resolve(__dirname, '../../../vendor/vscode/src/vs');
const MODERN = 'workbench/contrib/modernUI/browser/media';
const SIZES = 'platform/theme/common/sizes/baseSizes.ts';
const appDefaults = fs.readFileSync(path.resolve(__dirname, '../../core/configuration.ts'), 'utf8');

type Watched = {what: string; file: string; find: RegExp; ours: string};

// Each value BRcode types because VS Code keeps it in CSS or code: where it is there, and what it is here.
const WATCHED: Watched[] = [
  {what: 'step between levels', file: 'base/browser/ui/tree/abstractTree.ts', find: /static readonly DefaultIndent = (\d+);/, ours: String(TREE.indent)},
  {what: 'space of the arrow', file: 'base/browser/ui/tree/media/tree.css', find: /\.monaco-tl-twistie \{[^}]*\bwidth: (\d+)px/, ours: String(TREE.twistie)},
  {what: 'gap after the arrow', file: 'base/browser/ui/tree/media/tree.css', find: /\.monaco-tl-twistie \{[^}]*padding-right: (\d+)px/, ours: String(TREE.twistieGap)},
  {what: 'shift of the arrow', file: 'base/browser/ui/tree/media/tree.css', find: /\.monaco-tl-twistie \{[^}]*transform: translateX\((\d+)px\)/, ours: String(TREE.twistieShift)},
  {what: 'space of the file icon', file: 'base/browser/ui/iconLabel/iconlabel.css', find: /\.monaco-icon-label::before \{[^}]*\bwidth: (\d+)px/, ours: String(TREE.twistie)},
  {what: 'gap after the file icon', file: 'base/browser/ui/iconLabel/iconlabel.css', find: /\.monaco-icon-label::before \{[^}]*padding-right: (\d+)px/, ours: String(TREE.twistieGap)},
  {what: 'text size the icon scales from', file: 'workbench/browser/media/style.css', find: /\.monaco-workbench \{\s*font-size: (\d+)px/, ours: String(TREE.textSize)},
  {what: 'file icon size in percent', file: '../../extensions/theme-seti/icons/vs-seti-icon-theme.json', find: /"size": "(\d+)%"/, ours: String(TREE.iconScale * 100)},
  {what: 'line width', file: 'base/browser/ui/tree/media/tree.css', find: /\.indent-guide \{[^}]*border-left: (\d+)px solid/, ours: String(TREE.lineWidth)},
  {what: 'line fade in seconds', file: 'base/browser/ui/tree/media/tree.css', find: /\.indent-guide \{\s*transition: opacity ([\d.]+)s/, ours: String(TREE.lineFadeMs / 1000)},
  {what: 'default of the lines setting', file: 'platform/list/browser/listService.ts', find: /\[treeRenderIndentGuidesKey\]: \{[^}]*default: '(\w+)'/, ours: /renderIndentGuides: '(\w+)'/.exec(appDefaults)![1]},
  {what: 'row inset rule', file: `${MODERN}/padding.css`, find: /\.pane-body:not\(\.chat-viewpane\) \.monaco-list-row,[^{]*\{\s*left: var\((--vscode-spacing-size40)\)/, ours: '--vscode-spacing-size40'},
  {what: 'row inset', file: SIZES, find: /registerSize\('spacing\.size40',\s*sizeForAllThemes\((\d+)/, ours: String(TREE.rowInset)},
  {what: 'row corner rule', file: `${MODERN}/roundedCorners.css`, find: /\.monaco-list-row:not\(\.separator\) \{\s*border-radius: var\((--vscode-cornerRadius-small)\)/, ours: '--vscode-cornerRadius-small'},
  {what: 'row corner', file: SIZES, find: /registerSize\('cornerRadius\.small',\s*sizeForAllThemes\((\d+)/, ours: String(TREE.rowCorner)},
  {what: 'rounded rows on by default', file: 'workbench/browser/workbench.contribution.ts', find: /\[LayoutSettings\.MODERN_UI\]: \{[^}]*'?default'?: (\w+)/, ours: 'true'},
];

const compare = ({what, file, find, ours}: Watched, text = fs.readFileSync(path.join(VS, file), 'utf8')) => {
  const theirs = find.exec(text)?.[1] ?? 'not found';
  if (theirs !== ours) {
    throw new Error(`${what}: BRcode has ${ours}, VS Code has ${theirs} in ${file}`);
  }
};

test.each(WATCHED)('US4-AC4: $what is VS Code\'s', watched => compare(watched));

test.each(WATCHED)('US4-AC4: a changed $what fails and names the file and both values', watched => {
  const text = fs.readFileSync(path.join(VS, watched.file), 'utf8');
  const [whole, value] = watched.find.exec(text)!;
  const changed = text.replace(whole, whole.slice(0, whole.lastIndexOf(value)) + 'x99' + whole.slice(whole.lastIndexOf(value) + value.length));
  expect(() => compare(watched, changed)).toThrow(watched.file);
  expect(() => compare(watched, changed)).toThrow(`BRcode has ${watched.ours}`);
});
