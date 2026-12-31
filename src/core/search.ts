/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {IConfigurationService, type Json} from './configuration';
import {FileError, IFileService} from './files';
import {createExcludeMatcher} from './glob';
import {createDecorator, getServices} from './instantiation';
import {textStamp, type FileMatches, type TextMatch, type TextSearchRequest} from './searchTypes';
import {getPublishedIdentity} from './workspace';

export interface ISearchService {
  searchText(query: TextSearchRequest, report: (files: FileMatches[]) => void, cancelled: () => boolean): Promise<{limitHit: boolean}>;
}

export const ISearchService = createDecorator<ISearchService>('searchService');

// The scan of the Search page while the extension host does not run; ripgrep in the sidecar otherwise.
export class SearchService implements ISearchService {
  async searchText(query: TextSearchRequest, report: (files: FileMatches[]) => void, cancelled: () => boolean): Promise<{limitHit: boolean}> {
    if (!query.pattern) {
      return {limitHit: false};
    }
    const identity = getPublishedIdentity();
    if (!identity?.posixRoot) {
      throw new FileError('PERM', 'no workspace');
    }
    const files = getServices().get(IFileService);
    const pattern = searchRegExp(query);
    const unsaved = new Map(query.dirty.map(d => [d.path, d.text]));
    const isExcluded = createExcludeMatcher(Object.fromEntries(query.excludes.map(glob => [glob, true])));
    const isIncluded = query.includes.length ? createExcludeMatcher(Object.fromEntries(query.includes.map(glob => [glob, true]))) : () => true;
    const only = query.only && new Set(query.only);
    const max = query.maxResults ?? Infinity;
    let count = 0;
    const scan = async (dir: string, rel: string): Promise<void> => {
      for (const entry of await files.list(dir)) {
        if (count >= max || cancelled()) {
          return;
        }
        const path = rel ? `${rel}/${entry.name}` : entry.name;
        if (isExcluded(path)) {
          continue;
        }
        if (entry.type === 'directory') {
          await scan(entry.uri, path);
          continue;
        }
        if (entry.type !== 'file' || (only ? !only.has(path) : !isIncluded(path))) {
          continue;
        }
        const tab = unsaved.get(path);
        let disk: string | undefined;
        try {
          disk = (await files.read(entry.uri)).text;
        } catch (err) {
          if (!(err instanceof FileError && (err.code === 'OVERSIZE' || err.code === 'NOT_UTF8'))) {
            throw err;
          }
          if (tab === undefined) {
            continue;
          }
        }
        const text = tab ?? (disk as string);
        // As ripgrep and the editor, columns on the first line do not count a byte order mark.
        const matches = findInText(text.replace(/^\uFEFF/, ''), pattern, max - count);
        if (matches.length && !cancelled()) {
          count += matches.length;
          report([{path, matches, stamp: textStamp(text), ...(tab !== undefined && disk !== undefined && {disk: textStamp(disk)})}]);
        }
      }
    };
    await scan(identity.posixRoot, '');
    return {limitHit: count >= max};
  }
}

/** vendor base/common/strings createRegExp, which Metro cannot load. */
function searchRegExp({pattern, isRegExp, isCaseSensitive, isWordMatch}: TextSearchRequest): RegExp {
  let source = isRegExp ? pattern : pattern.replace(/[\\{}*+?|^$.[\]()]/g, '\\$&');
  if (isWordMatch) {
    if (!/\B/.test(source.charAt(0))) {
      source = `\\b${source}`;
    }
    if (!/\B/.test(source.charAt(source.length - 1))) {
      source = `${source}\\b`;
    }
  }
  return new RegExp(source, isCaseSensitive ? 'g' : 'gi');
}

function findInText(text: string, pattern: RegExp, max: number): TextMatch[] {
  const found: TextMatch[] = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length && found.length < max; i++) {
    const line = lines[i].replace(/\r$/, '');
    pattern.lastIndex = 0;
    for (let match = pattern.exec(line); match && found.length < max; match = pattern.exec(line)) {
      const start = match.index;
      const end = start + match[0].length;
      const head = line.slice(0, start).trimStart();
      found.push({
        line: i + 1,
        column: start + 1,
        endLine: i + 1,
        endColumn: end + 1,
        before: head.length > 26 ? `…${head.slice(-26)}` : head,
        inside: match[0].slice(0, 250),
        after: line.slice(end, end + 250),
        context: line,
        contextStart: start,
        contextEnd: end,
      });
      if (!match[0].length) {
        pattern.lastIndex++;
      }
    }
  }
  return found;
}

const SCOPES = ['default', 'user', 'workspace'] as const;

function settingLayers(section: string): {[glob: string]: Json} {
  const config = getServices().get(IConfigurationService);
  const merged: {[glob: string]: Json} = {};
  for (const scope of SCOPES) {
    const layer = config.getConfiguration(section, scope);
    if (layer !== null && typeof layer === 'object' && !Array.isArray(layer)) {
      Object.assign(merged, layer);
    }
  }
  return merged;
}

/** The paths files.exclude hides: from the Explorer. */
export const filesExcluded = (): ((relPath: string) => boolean) => createExcludeMatcher(settingLayers('files.exclude'));
/** What search and Go to File leave out. */
export const searchExcluded = (): ((relPath: string) => boolean) => createExcludeMatcher(excludeSettings());

/** The same exclusions as glob patterns, for ripgrep. */
export const searchExcludeGlobs = (): string[] => Object.entries(excludeSettings()).filter(([, on]) => on === true).map(([glob]) => glob);

/** search.exclude inherits files.exclude, as in VS Code; each layer merges per key, so a flat dotted user key keeps the defaults. */
function excludeSettings(): {[glob: string]: Json} {
  return {...settingLayers('files.exclude'), ...settingLayers('search.exclude')};
}

export function registerSearch(): void {
  getServices().register(ISearchService, new SearchService());
}
