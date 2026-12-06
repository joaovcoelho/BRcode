/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// MainThreadWorkspace.$startFileSearch and $startTextSearch (workspace.findFiles, findTextInFiles and
// their 2 variants). The vendor runs its own ripgrep wrappers; here the bundled `rg` (on PATH, see
// ExecSupport.kt) is spawned directly. Shapes: vendor mainThreadWorkspace.ts, searchExtConversionTypes
// via extHostWorkspace.ts. Text ranges are 0-based; preview lines count from the first matched line.

import {spawn} from 'child_process';
import * as path from 'path';

type UriComponents = {scheme: string; path: string};
type Glob = string | string[] | undefined;
type Token = {isCancellationRequested?: boolean; onCancellationRequested?: (listener: () => void) => {dispose(): void}};

type QueryOptions = {
  includePattern?: Glob;
  filePattern?: string;
  excludePattern?: {pattern: Glob}[];
  maxResults?: number;
  disregardIgnoreFiles?: boolean;
  disregardGlobalIgnoreFiles?: boolean;
  disregardParentIgnoreFiles?: boolean;
  disregardExcludeSettings?: boolean;
  disregardSearchExcludeSettings?: boolean;
  ignoreSymlinks?: boolean;
  ignoreGlobCase?: boolean;
};

type PatternInfo = {pattern: string; isRegExp?: boolean; isWordMatch?: boolean; isMultiline?: boolean; isCaseSensitive?: boolean};
type RgText = {text?: string; bytes?: string};
type RgMatch = {path: RgText; lines: RgText; line_number: number; submatches: {start: number; end: number}[]};
type SearchProxy = {$handleTextSearchResult(result: unknown, requestId: number): void};
export type ExcludeSettings = () => {files?: Record<string, unknown>; search?: Record<string, unknown>};

// Used when a setting is missing: the vendor defaults.
const FILES_EXCLUDE = ['**/.git', '**/.svn', '**/.hg', '**/CVS', '**/.DS_Store', '**/Thumbs.db'];
const SEARCH_EXCLUDE = ['**/node_modules', '**/bower_components', '**/*.code-search'];

let warned = false;

const list = (glob: Glob) => ([] as string[]).concat(glob ?? []).filter(Boolean);
// shortcut: an exclude with a `when` sibling clause is skipped, upgrade if an extension depends on it.
const enabledGlobs = (map: Record<string, unknown> | undefined, fallback: string[]) =>
  map ? Object.entries(map).filter(([, on]) => on === true).map(([glob]) => glob) : fallback;
const bytesOf = (value: RgText) => (value.text !== undefined ? Buffer.from(value.text) : Buffer.from(value.bytes ?? '', 'base64'));
const fileUri = (p: string) => ({$mid: 1, scheme: 'file', authority: '', path: p, query: '', fragment: ''});

function folderPath(root: string, folder: UriComponents | null): string | undefined {
  return folder ? (folder.scheme === 'file' ? folder.path : undefined) : root;
}

// An include glob from an extension outranks ignore files in rg, as in the vendor's own rg calls.
function commonArgs(o: QueryOptions, settings: ReturnType<ExcludeSettings>): string[] {
  const args = ['--hidden', '--no-messages', '--no-config', '--no-require-git'];
  if (o.disregardIgnoreFiles) {
    args.push('--no-ignore');
  }
  if (o.disregardGlobalIgnoreFiles) {
    args.push('--no-ignore-global');
  }
  if (o.disregardParentIgnoreFiles) {
    args.push('--no-ignore-parent');
  }
  if (!o.ignoreSymlinks) {
    args.push('--follow');
  }
  if (o.ignoreGlobCase) {
    args.push('--glob-case-insensitive');
  }
  const excludes = [
    ...(o.disregardExcludeSettings ? [] : enabledGlobs(settings.files, FILES_EXCLUDE)),
    ...(o.disregardSearchExcludeSettings ? [] : enabledGlobs(settings.search, SEARCH_EXCLUDE)),
    ...(o.excludePattern ?? []).flatMap(e => list(e.pattern)),
  ];
  return [
    ...args,
    ...[...list(o.includePattern), ...list(o.filePattern)].map(g => `--glob=${g}`),
    ...excludes.map(g => `--glob=!${g}`),
  ];
}

/** Runs rg and hands each stdout line to onLine; a true answer kills rg. Resolves when rg ends, fails to start, or is cancelled. */
function runRg(args: string[], cwd: string, token: Token | undefined, onLine: (line: string) => boolean, log: (text: string) => void): Promise<void> {
  return new Promise(resolve => {
    let stopped = false;
    let carry = '';
    const child = spawn('rg', args, {cwd, stdio: ['ignore', 'pipe', 'ignore']});
    const stop = () => {
      stopped = true;
      child.kill();
    };
    const subscription = token?.onCancellationRequested?.(stop);
    const finish = () => {
      subscription?.dispose();
      resolve();
    };
    const feed = (line: string) => {
      if (!stopped && line && onLine(line)) {
        stop();
      }
    };
    child.on('error', err => {
      if (!warned) {
        warned = true;
        log(`workspace search unavailable, rg failed to start: ${err.message}`);
      }
      finish();
    });
    child.on('close', () => {
      feed(carry);
      finish();
    });
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      const lines = (carry + chunk).split('\n');
      carry = lines.pop() ?? '';
      lines.forEach(feed);
    });
  });
}

function matchOf(data: RgMatch, remaining: number) {
  const bytes = bytesOf(data.lines);
  const first = data.line_number - 1;
  const at = (offset: number) => {
    const lines = bytes.subarray(0, offset).toString().split('\n');
    return {line: first + lines.length - 1, col: lines[lines.length - 1].length};
  };
  // rg reports no submatch for some regexes that still match the line.
  const submatches = (data.submatches.length ? data.submatches : [{start: 0, end: 0}]).slice(0, remaining);
  return {
    previewText: bytes.toString(),
    rangeLocations: submatches.map(s => {
      const a = at(s.start);
      const b = at(s.end);
      return {
        source: {startLineNumber: a.line, startColumn: a.col, endLineNumber: b.line, endColumn: b.col},
        preview: {startLineNumber: a.line - first, startColumn: a.col, endLineNumber: b.line - first, endColumn: b.col},
      };
    }),
  };
}

export function searchHandlers(root: string, getProxy: () => SearchProxy, log: (text: string) => void, excludeSettings: ExcludeSettings = () => ({})) {
  return {
    'MainThreadWorkspace.$startFileSearch': async (folder: UriComponents | null, options: QueryOptions, token?: Token) => {
      const cwd = folderPath(root, folder);
      if (!cwd || token?.isCancellationRequested) {
        return null;
      }
      const max = options.maxResults ?? Infinity;
      const found: unknown[] = [];
      await runRg(['--files', ...commonArgs(options, excludeSettings()), cwd], cwd, token, line => {
        found.push(fileUri(line));
        return found.length >= max;
      }, log);
      return token?.isCancellationRequested ? null : found;
    },
    // shortcut: previewOptions and surroundingContext are ignored (full lines, no context lines), and
    // an invalid regex answers empty instead of an error; upgrade when an extension needs them.
    'MainThreadWorkspace.$startTextSearch': async (pattern: PatternInfo, folder: UriComponents | null, options: QueryOptions, requestId: number, token?: Token) => {
      const cwd = folderPath(root, folder);
      if (!cwd || token?.isCancellationRequested) {
        return null;
      }
      const args = ['--json', ...commonArgs(options, excludeSettings()), `--regexp=${pattern.pattern}`];
      if (!pattern.isRegExp) {
        args.push('--fixed-strings');
      }
      if (!pattern.isCaseSensitive) {
        args.push('--ignore-case');
      }
      if (pattern.isWordMatch) {
        args.push('--word-regexp');
      }
      if (pattern.isMultiline) {
        args.push('--multiline');
      }
      const max = options.maxResults ?? Infinity;
      let count = 0;
      await runRg([...args, cwd], cwd, token, line => {
        let record: {type?: string; data?: RgMatch};
        try {
          record = JSON.parse(line);
        } catch {
          return false;
        }
        if (record.type !== 'match' || !record.data) {
          return false;
        }
        const match = matchOf(record.data, max - count);
        count += match.rangeLocations.length;
        getProxy().$handleTextSearchResult({resource: fileUri(path.posix.normalize(bytesOf(record.data.path).toString())), results: [match]}, requestId);
        return count >= max;
      }, log);
      return token?.isCancellationRequested ? null : {limitHit: count >= max};
    },
  };
}
