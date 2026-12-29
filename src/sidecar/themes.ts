/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// The colour themes of installed extensions, resolved by VS Code's own ColorThemeData. The colours BRcode's
// built-in themes get from the workbench come from generated/colorDefaults.json (scripts/build-themes.js).

import * as fs from 'fs';
import {Color, RGBA} from '../../vendor/vscode/src/vs/base/common/color.js';
import {URI} from '../../vendor/vscode/src/vs/base/common/uri.js';
import {getColorRegistry} from '../../vendor/vscode/src/vs/platform/theme/common/colorRegistry.js';
import {ColorThemeData} from '../../vendor/vscode/src/vs/workbench/services/themes/common/colorThemeData.js';
import table from '../host/generated/colorDefaults.json';
import type {Theme, TokenRule} from '../host/themes';

type Json = Record<string, any>;

// Monaco's token names and the TextMate scopes a grammar gives the same text, the first that the theme colours.
// shortcut: Monaco's tokenizers are coarser than TextMate grammars; a TextMate tokenizer in the page removes this table.
const TOKEN_SCOPES: {[token: string]: string[]} = {
  comment: ['comment'],
  string: ['string'],
  'string.key.json': ['support.type.property-name.json', 'support.type.property-name'],
  number: ['constant.numeric'],
  keyword: ['keyword.control', 'storage.type', 'keyword'],
  'keyword.json': ['constant.language'],
  type: ['entity.name.type', 'support.type', 'support.class'],
  function: ['entity.name.function', 'support.function'],
  predefined: ['support.function'],
  variable: ['variable.other.readwrite', 'variable'],
  constant: ['variable.other.constant', 'constant.language', 'constant'],
  regexp: ['constant.regexp', 'string.regexp'],
  tag: ['entity.name.tag'],
  'attribute.name': ['entity.other.attribute-name'],
  'attribute.value': ['string'],
  delimiter: ['punctuation'],
  operator: ['keyword.operator'],
};

let registered: string[] | undefined;

/** The ids of the registry, filled once, when the first theme needs it. */
function colorIds(): string[] {
  if (!registered) {
    const revive = (value: any): any => {
      if (Array.isArray(value)) {
        return value.map(revive);
      }
      if (value === null || typeof value !== 'object') {
        return value;
      }
      return 'r' in value
        ? new Color(new RGBA(value.r, value.g, value.b, value.a))
        : Object.fromEntries(Object.entries(value).map(([key, part]) => [key, revive(part)]));
    };
    const registry = getColorRegistry();
    for (const [id, defaults] of Object.entries(table)) {
      registry.registerColor(id, revive(defaults), '');
    }
    registered = Object.keys(table);
  }
  return registered;
}

function tokenRules(data: ColorThemeData): TokenRule[] {
  return Object.entries(TOKEN_SCOPES).flatMap(([token, scopes]) => {
    const style = data.resolveScopes(scopes.map(scope => [scope]));
    if (!style) {
      return [];
    }
    const fontStyle = (['italic', 'bold', 'underline', 'strikethrough'] as const).filter(name => style[name]).join(' ');
    return [{token, ...(style.foreground && {foreground: Color.Format.CSS.formatHex(style.foreground)}), ...(fontStyle && {fontStyle})}];
  });
}

async function resolve(extension: Json, contribution: Json): Promise<Theme> {
  const id = extension.identifier.value as string;
  const data = ColorThemeData.fromExtensionTheme(contribution as never, URI.joinPath(URI.revive(extension.extensionLocation), contribution.path), {
    extensionId: id,
    extensionPublisher: extension.publisher,
    extensionName: extension.name,
    extensionIsBuiltin: false,
  });
  await data.ensureLoaded({readExtensionResource: (uri: URI) => fs.promises.readFile(uri.fsPath, 'utf8')} as never);
  const colors: Theme['colors'] = {};
  for (const colorId of colorIds()) {
    const color = data.getColor(colorId);
    if (color) {
      colors[colorId] = Color.Format.CSS.formatHexA(color, true);
    }
  }
  return {id: data.settingsId!, label: data.label, type: data.type, colors, rules: tokenRules(data)};
}

/** Every theme of `contributes.themes`; one whose file does not load is logged and left out. */
export async function extensionThemes(extensions: Json[], log: (text: string) => void): Promise<Theme[]> {
  const themes: Theme[] = [];
  for (const extension of extensions) {
    const list = extension.contributes?.themes;
    for (const contribution of Array.isArray(list) ? list : []) {
      if (typeof contribution?.path !== 'string') {
        continue;
      }
      try {
        themes.push(await resolve(extension, contribution));
      } catch (err) {
        log(`theme ${contribution.path} of ${extension.identifier.value}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
  return themes;
}
