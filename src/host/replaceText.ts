/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// What a replace writes. The result rows, the comparison and the write all go through here.

import type {TextMatch, TextSearchRequest} from '../core/searchTypes';
import {ReplacePattern} from './generated/vscodeSearch';

export type ReplaceQuery = Pick<TextSearchRequest, 'pattern' | 'isRegExp' | 'isCaseSensitive' | 'isWordMatch'>;

/**
 * The new text of one match, as VS Code computes it (searchTreeModel/match.ts replaceString), with its
 * ReplacePattern. Throws when the pattern is not one JavaScript reads.
 */
export function replacer(query: ReplaceQuery, replaceText: string, preserveCase: boolean): (match: TextMatch) => string {
  const pattern = new ReplacePattern(replaceText, query);
  return ({context, contextStart, contextEnd}) => {
    for (const text of [context.slice(contextStart, contextEnd), context]) {
      for (const candidate of [text, text.replace(/\r\n/g, '\n')]) {
        const found = pattern.getReplaceString(candidate, preserveCase);
        if (found !== null) {
          return found;
        }
      }
    }
    return pattern.pattern;
  };
}

export type Edit = {match: TextMatch; text: string};

/** Offset of a 1-based line and column; a byte order mark is not a column. */
function offsetOf(starts: number[], bom: number, line: number, column: number): number {
  return (line === 1 ? bom : starts[line - 1]) + column - 1;
}

/**
 * `text` with the matches replaced: everything else stays byte for byte, the byte order mark, the line
 * endings and a missing final line break included. Undefined when a match is no longer where it was found.
 */
export function applyReplacements(text: string, edits: Edit[]): string | undefined {
  const bom = text.startsWith('\uFEFF') ? 1 : 0;
  const starts = [0];
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) {
    starts.push(i + 1);
  }
  const crlf = text.includes('\r\n');
  const spans = [];
  for (const {match, text: replacement} of edits) {
    if (match.endLine > starts.length) {
      return undefined;
    }
    const start = offsetOf(starts, bom, match.line, match.column);
    const end = offsetOf(starts, bom, match.endLine, match.endColumn);
    if (end > text.length || (match.line === match.endLine && !text.startsWith(match.inside, start))) {
      return undefined;
    }
    // As VS Code's edits, a new line in the replacement takes the file's line ending.
    spans.push({start, end, replacement: crlf ? replacement.replace(/\r?\n/g, '\r\n') : replacement});
  }
  spans.sort((a, b) => b.start - a.start);
  return spans.reduce((out, s) => out.slice(0, s.start) + s.replacement + out.slice(s.end), text);
}
