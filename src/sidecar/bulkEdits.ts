/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// IBulkEditService for the vendor MainThreadBulkEdits (workspace.applyEdit, code actions, renames).
// Text edits go to the app first (an open tab keeps one undo history); a file the app does not have
// open is edited on disk. File edits run on disk, inside the workspace folder only.

import {promises as fsp} from 'fs';
import * as path from 'path';
import type {URI} from '../../vendor/vscode/src/vs/base/common/uri.js';
import {ResourceFileEdit, ResourceTextEdit} from '../../vendor/vscode/src/vs/editor/browser/services/bulkEditService.js';

type Ask = (name: string, args: unknown, timeoutMs: number) => Promise<unknown>;
type Range = {startLine: number; startColumn: number; endLine: number; endColumn: number};
type TextChange = {range: Range; text: string};
type FileOptions = {overwrite?: boolean; ignoreIfNotExists?: boolean; ignoreIfExists?: boolean; recursive?: boolean; copy?: boolean; folder?: boolean; contents?: Promise<{buffer: Uint8Array}>};
type FileEdit = {oldResource?: URI; newResource?: URI; options?: FileOptions};
type TextEdit = {resource: URI; textEdit: {range: {startLineNumber: number; startColumn: number; endLineNumber: number; endColumn: number}; text: string}};

const APPLY_TIMEOUT_MS = 10_000;

/** Applies edits bottom-up so earlier offsets stay valid; equal starts keep their order. */
export function applyTextEdits(text: string, edits: TextChange[]): string {
  const starts = [0];
  const ends: number[] = [];
  for (const m of text.matchAll(/\r\n|\r|\n/g)) {
    ends.push(m.index!);
    starts.push(m.index! + m[0].length);
  }
  ends.push(text.length);
  const offset = (line: number, column: number) => {
    const i = Math.min(Math.max(line, 1), starts.length) - 1;
    return Math.max(starts[i], Math.min(starts[i] + column - 1, ends[i]));
  };
  return edits
    .map((e, index) => ({index, start: offset(e.range.startLine, e.range.startColumn), end: offset(e.range.endLine, e.range.endColumn), text: e.text}))
    .sort((a, b) => b.start - a.start || b.index - a.index)
    .reduce((result, e) => result.slice(0, e.start) + e.text + result.slice(e.end), text);
}

export class BulkEditAdapter {
  readonly _serviceBrand = undefined;

  /**
   * @param root absolute folder; file edits and disk text edits stay inside it
   * @param diskChanged told the new text of a file written here, so a mirrored document follows
   */
  constructor(
    private readonly ask: Ask,
    private readonly root: string,
    private readonly diskChanged: (uri: string, text: string) => void,
    private readonly log: (text: string) => void,
    private readonly mirrored: (uri: string) => string | undefined = () => undefined,
  ) {}

  hasPreviewHandler(): boolean {
    return false;
  }

  setPreviewHandler() {
    return {dispose() {}};
  }

  async apply(edit: {edits: unknown[]} | unknown[]): Promise<{ariaSummary: string; isApplied: boolean}> {
    const edits = Array.isArray(edit) ? edit : edit.edits;
    // Text edits of one resource apply together; a file edit in between keeps the order (create, then insert).
    let pending = new Map<string, {resource: URI; edits: TextChange[]}>();
    const flush = async () => {
      for (const group of pending.values()) {
        await this.applyText(group.resource, group.edits);
      }
      pending = new Map();
    };
    try {
      for (const e of edits) {
        if (ResourceTextEdit.is(e)) {
          const {resource, textEdit} = e as TextEdit;
          const group = pending.get(resource.toString()) ?? {resource, edits: []};
          const r = textEdit.range;
          group.edits.push({range: {startLine: r.startLineNumber, startColumn: r.startColumn, endLine: r.endLineNumber, endColumn: r.endColumn}, text: textEdit.text});
          pending.set(resource.toString(), group);
        } else if (ResourceFileEdit.is(e)) {
          await flush();
          await this.applyFile(e as FileEdit);
        } else {
          throw new Error('unsupported edit');
        }
      }
      await flush();
      return {ariaSummary: '', isApplied: true};
    } catch (err) {
      this.log(`workspace edit failed: ${err instanceof Error ? err.message : String(err)}`);
      return {ariaSummary: '', isApplied: false};
    }
  }

  private async applyText(resource: URI, edits: TextChange[]): Promise<void> {
    if ((await this.ask('applyEdits', {uri: resource.toString(), edits}, APPLY_TIMEOUT_MS)) === true) {
      const text = this.mirrored(resource.toString());
      if (text !== undefined) {
        this.diskChanged(resource.toString(), applyTextEdits(text, edits));
      }
      return;
    }
    const file = this.inside(resource);
    const text = applyTextEdits(await fsp.readFile(file, 'utf8'), edits);
    await fsp.writeFile(file, text);
    this.diskChanged(resource.toString(), text);
  }

  private async applyFile({oldResource, newResource, options = {}}: FileEdit): Promise<void> {
    const from = oldResource && this.inside(oldResource);
    const to = newResource && this.inside(newResource);
    if (to && (await exists(to)) && from !== to) {
      if (options.ignoreIfExists) {
        return;
      }
      if (!options.overwrite) {
        throw new Error(`${path.basename(to)} already exists`);
      }
      await fsp.rm(to, {recursive: true, force: true});
    }
    if (from && to) {
      await fsp.mkdir(path.dirname(to), {recursive: true});
      await (options.copy ? fsp.cp(from, to, {recursive: true}) : fsp.rename(from, to));
    } else if (from) {
      await fsp.rm(from, {recursive: options.recursive === true, force: options.ignoreIfNotExists === true});
    } else if (to) {
      await fsp.mkdir(options.folder ? to : path.dirname(to), {recursive: true});
      if (!options.folder) {
        await fsp.writeFile(to, options.contents ? (await options.contents).buffer : '');
      }
    }
  }

  // shortcut: a symlink inside the folder that points outside is followed; resolve real paths when
  // extensions get less trust.
  private inside(resource: URI): string {
    if (resource.scheme !== 'file') {
      throw new Error(`${resource.scheme} resources cannot be edited on disk`);
    }
    const relative = path.relative(this.root, resource.fsPath);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new Error(`${path.basename(resource.fsPath)} is outside the workspace folder`);
    }
    return resource.fsPath;
  }
}

const exists = (file: string) => fsp.access(file).then(() => true, () => false);
