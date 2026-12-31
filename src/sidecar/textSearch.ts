/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// The Search page's engine: VS Code's RipgrepTextSearchEngine, with its results sent to the app in
// batches. A tab with unsaved edits is searched in a private copy of its text, and its file on disk is
// left out, as VS Code's searchService does with open editors.

import * as fs from 'fs';
import * as path from 'path';
import {CancellationTokenSource} from '../../vendor/vscode/src/vs/base/common/cancellation.js';
import {lcut} from '../../vendor/vscode/src/vs/base/common/strings.js';
import {URI} from '../../vendor/vscode/src/vs/base/common/uri.js';
import {Progress} from '../../vendor/vscode/src/vs/platform/progress/common/progress.js';
import {deserializeSearchError} from '../../vendor/vscode/src/vs/workbench/services/search/common/search.js';
import type {TextSearchMatch2, TextSearchResult2} from '../../vendor/vscode/src/vs/workbench/services/search/common/searchExtTypes.js';
import {RipgrepTextSearchEngine} from '../../vendor/vscode/src/vs/workbench/services/search/node/ripgrepTextSearchEngine.js';
import {textStamp, type FileMatches, type TextMatch, type TextSearchRequest} from '../core/searchTypes';

// vendor searchTreeModel/match.ts
const MAX_PREVIEW_CHARS = 250;
const PREVIEW_BEFORE = 26;
const BATCH_MS = 100;
// The editor's limit: a larger file is never replaced, so it needs no stamp.
const MAX_STAMPED_BYTES = 2 * 1024 * 1024;

const stampOf = (file: string): string | undefined => {
  try {
    return fs.statSync(file).size > MAX_STAMPED_BYTES ? undefined : textStamp(fs.readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
};

function rowsOf(result: TextSearchMatch2): TextMatch[] {
  const lines = result.previewText.split('\n');
  return result.ranges.map(({sourceRange, previewRange}) => {
    const text = lines[previewRange.start.line].replace(/\r$/, '');
    const end = previewRange.start.line === previewRange.end.line ? previewRange.end.character : text.length;
    const before = lcut(text.substring(0, previewRange.start.character), PREVIEW_BEFORE, '…');
    const inside = text.substring(previewRange.start.character, end).substring(0, Math.max(0, MAX_PREVIEW_CHARS - before.length));
    return {
      line: sourceRange.start.line + 1,
      column: sourceRange.start.character + 1,
      endLine: sourceRange.end.line + 1,
      endColumn: sourceRange.end.character + 1,
      before,
      inside,
      after: text.substring(end).substring(0, Math.max(0, MAX_PREVIEW_CHARS - before.length - inside.length)),
      context: text,
      contextStart: previewRange.start.character,
      contextEnd: end,
    };
  });
}

/** `scratch` is private app storage for the copies of unsaved text. */
export function createTextSearch(root: string, scratch: string, emit: (msg: {[key: string]: unknown}) => void, log: (text: string) => void) {
  const running = new Map<number, CancellationTokenSource>();
  const engine = new RipgrepTextSearchEngine({appendLine: () => {}});
  // What a killed app left behind.
  fs.rmSync(scratch, {recursive: true, force: true});

  async function search(id: number, request: TextSearchRequest): Promise<void> {
    const source = new CancellationTokenSource();
    running.set(id, source);
    const max = request.maxResults ?? Number.MAX_SAFE_INTEGER;
    // ripgrep reports each match by itself; one entry for each file keeps the app's merge cheap.
    let pending = new Map<string, TextMatch[]>();
    const stamps = new Map<string, {stamp?: string; disk?: string}>();
    const stampsOf = (file: string) => {
      let known = stamps.get(file);
      if (!known) {
        const unsavedText = request.dirty.find(d => path.posix.normalize(d.path) === file)?.text;
        known = unsavedText === undefined ? {stamp: stampOf(path.join(root, file))} : {stamp: textStamp(unsavedText), disk: stampOf(path.join(root, file))};
        stamps.set(file, known);
      }
      return known;
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    let sent = false;
    let count = 0;
    let copies: string | undefined;
    const flush = () => {
      clearTimeout(timer);
      timer = undefined;
      if (pending.size && !source.token.isCancellationRequested) {
        const files: FileMatches[] = [...pending].map(([file, matches]) => ({path: file, matches, ...stampsOf(file)}));
        emit({type: 'textSearchResults', id, files});
        sent = true;
      }
      pending = new Map();
    };
    const run = (folder: string, limit: number, useIgnoreFiles: boolean, skip: Set<string>) =>
      engine.provideTextSearchResultsWithRgOptions(
        // A fresh object each run: the engine rewrites the pattern.
        {pattern: request.pattern, isRegExp: request.isRegExp, isCaseSensitive: request.isCaseSensitive, isWordMatch: request.isWordMatch},
        {
          folderOptions: {
            folder: URI.file(folder),
            // VS Code's escapeGlobPattern for the paths of open editors and changed files.
            includes: request.only ? request.only.map(file => file.replace(/[?*{}()[\]]/g, '[$&]')) : request.includes,
            excludes: request.excludes,
            useIgnoreFiles: {local: useIgnoreFiles, parent: request.useParentIgnoreFiles, global: request.useGlobalIgnoreFiles},
            followSymlinks: request.followSymlinks,
            ignoreGlobCase: false,
            encoding: 'utf8',
          },
          maxResults: limit,
          previewOptions: {matchLines: 1, charsPerLine: request.isRegExp ? 10000 : 1000},
          maxFileSize: undefined,
          surroundingContext: 0,
        },
        new Progress<TextSearchResult2>(value => {
          const result = value as TextSearchMatch2;
          const file = path.posix.normalize(path.relative(folder, result.uri.fsPath));
          if (skip.has(file)) {
            return;
          }
          const matches = rowsOf(result);
          count += matches.length;
          const known = pending.get(file);
          if (known) {
            known.push(...matches);
          } else {
            pending.set(file, matches);
          }
          if (!sent) {
            flush();
          } else {
            timer ??= setTimeout(flush, BATCH_MS);
          }
        }),
        source.token,
      );
    try {
      let limitHit = false;
      const unsaved = new Set<string>();
      if (request.dirty.length) {
        fs.mkdirSync(scratch, {recursive: true});
        copies = fs.mkdtempSync(path.join(scratch, 'search-'));
        for (const {path: file, text} of request.dirty) {
          const target = path.join(copies, file);
          if (target.startsWith(copies + path.sep)) {
            unsaved.add(path.posix.normalize(file));
            fs.mkdirSync(path.dirname(target), {recursive: true});
            fs.writeFileSync(target, text);
          }
        }
        limitHit = !!(await run(copies, max, false, new Set())).limitHit;
      }
      if (!source.token.isCancellationRequested && count < max) {
        limitHit = !!(await run(root, max - count, request.useIgnoreFiles, unsaved)).limitHit || limitHit;
      }
      flush();
      if (!source.token.isCancellationRequested) {
        emit({type: 'textSearchDone', id, limitHit: limitHit || count >= max});
      }
    } catch (err) {
      flush();
      const message = deserializeSearchError(err as Error).message;
      log(`search failed: ${message}`);
      emit({type: 'textSearchDone', id, limitHit: false, error: message});
    } finally {
      running.delete(id);
      source.dispose();
      if (copies) {
        fs.rmSync(copies, {recursive: true, force: true});
      }
    }
  }

  return {
    start: (id: number, request: TextSearchRequest) => search(id, request),
    cancel: (id: number) => running.get(id)?.cancel(),
  };
}
