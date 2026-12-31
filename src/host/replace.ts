/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// Replace in files and its Undo. The order that keeps the user's text safe: check every file, back up
// every old text, then write block by block, each file checked again right before it is written. A block
// is one mirror run, so the manifest is read and written once for it, and a few files go side by side.

import {asFileUri, FileError, MAX_FILE_BYTES, posixRootPath, toWorkspaceUri} from '../core/files';
import {textStamp} from '../core/searchTypes';
import {getEditorBridge} from '../services/editorBridge';
import {useEditorTabs} from '../ui/useEditorTabs';
import {publishDirty, publishSaved} from './editors';
import {read, write} from './files';
import {baseStat} from './hotExit';
import {beforeFullSync, mirrorBlock, pushFile, sameOnBothSides} from './mirror';
import {addRecord, BLOCK, readBackup, records, removeRecord, updateRecord, type Backup, type JournalIo, type JournalRecord} from './replaceJournal';
import {applyReplacements, type Edit} from './replaceText';
import {markDirty, saveActive} from './workingCopy';
import {getWorkspaceIdentity, relativeToWorkspace} from './workspace';

export type ReplaceTarget = {path: string; edits: Edit[]; stamp?: string; disk?: string};
export type ReplaceFailure = {path: string; reason: 'changed' | string};
export type ReplaceResult = {files: number; occurrences: number; failed: ReplaceFailure[]; written: {path: string; after: string}[]; /** Written, but typed in since: the tab keeps the user's text. */ newer: string[]};
export type LastReplace = {occurrences: number; files: number; /** Set when the app stopped in the middle: files done. */ stoppedAfter?: number};
export type UndoResult = {restored: number; newer: string[]; failed: ReplaceFailure[]; /** Old texts of the files that were not restored. */ old: {path: string; text: string}[]};

/** What writing needs; within one block they share a mirror run. */
export type BlockIo = {
  /** The file in the user's own folder: the same text as `disk` when there is one copy, else what it holds. */
  folder(path: string, disk: string): Promise<string>;
  /** Writes the app's copy and syncs that file: a `conflict` means the user's folder had newer text, which won. */
  save(path: string, text: string): Promise<{conflict?: string}>;
  /** Puts `text` in both copies whatever they hold: only over our own unfinished or failed write. */
  force(path: string, text: string): Promise<void>;
};

export type ReplaceIo = {
  block(job: (inside: BlockIo) => Promise<void>): Promise<void>;
  /** The file of the app's copy. */
  read(path: string): Promise<string>;
  /** As in BlockIo, outside a block. */
  folder(path: string, disk: string): Promise<string>;
  force(path: string, text: string): Promise<void>;
  /** Gets what the user typed in the file's tab into `tab`. */
  flush(path: string): Promise<void>;
  /** The unsaved text of the file's tab (null: none) and whether the disk changed under it. */
  tab(path: string): {text: string | null; stale: boolean};
  /**
   * The tab after a write: it held `from` when checked and shows `to`, `unsaved` with the dot. `edits` keep
   * the editor's Undo. False: the user typed meanwhile, and the tab keeps that text.
   */
  settle(path: string, from: string, to: string, unsaved: boolean, edits?: Edit[]): Promise<boolean>;
  journal: JournalIo;
};

const reason = (err: unknown): string => {
  if (err instanceof FileError && err.code === 'NOT_UTF8') {
    return 'it is not a UTF-8 file';
  }
  if (err instanceof FileError && err.code === 'OVERSIZE') {
    return 'it is larger than 2 MB';
  }
  if (err instanceof FileError && err.code === 'NOT_FOUND') {
    return 'changed';
  }
  return err instanceof Error ? err.message : String(err);
};

const utf8Length = (text: string) => encodeURIComponent(text).replace(/%../g, '_').length;

/** A write that stopped part way leaves the start of the text it was writing. */
const partOf = (text: string, ...whole: string[]) => whole.some(w => w.startsWith(text));

/** True while a replace or an Undo writes: a sync that starts then must not repair under it. */
let writing = false;

/** A few at once: each file waits mostly on the documents provider. */
const PARALLEL = 4;

async function sideBySide<T>(items: T[], job: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({length: Math.min(PARALLEL, items.length)}, async () => {
      while (next < items.length) {
        await job(items[next++]);
      }
    }),
  );
}

/** Each block of `items` as one mirror run. */
async function inBlocks<T>(io: ReplaceIo, items: T[], job: (inside: BlockIo, item: T) => Promise<void>): Promise<void> {
  for (let from = 0; from < items.length; from += BLOCK) {
    await io.block(inside => sideBySide(items.slice(from, from + BLOCK), item => job(inside, item)));
  }
}

/** Null: the file is as it was when searched; else why it may not be written. */
async function check(io: ReplaceIo, inside: BlockIo | null, {path, stamp, disk: diskStamp}: ReplaceTarget): Promise<{disk: string; tab: string | null} | {reason: string}> {
  try {
    const disk = await io.read(path);
    await io.flush(path);
    const {text: tab, stale} = io.tab(path);
    const same = tab === null ? textStamp(disk) === stamp : textStamp(tab) === stamp && textStamp(disk) === diskStamp;
    if (stale || !same || (inside && (await inside.folder(path, disk)) !== disk)) {
      return {reason: 'changed'};
    }
    return {disk, tab};
  } catch (err) {
    return {reason: reason(err)};
  }
}

export const replaceFiles = async (io: ReplaceIo, targets: ReplaceTarget[], progress?: (done: number, total: number) => void): Promise<ReplaceResult> =>
  whileWriting(() => replaceEach(io, targets, progress));

async function whileWriting<T>(job: () => Promise<T>): Promise<T> {
  writing = true;
  try {
    return await job();
  } finally {
    writing = false;
  }
}

async function replaceEach(io: ReplaceIo, targets: ReplaceTarget[], progress: (done: number, total: number) => void = () => {}): Promise<ReplaceResult> {
  // By position in `targets`, so what is reported keeps the order of the list whatever finishes first.
  const failures: (string | undefined)[] = [];
  const planned: ({target: ReplaceTarget; backup: Backup; at: number} | undefined)[] = [];
  // The user's folder is looked at once, right before each write: here only the app's copy and the tabs.
  await sideBySide(targets.map((target, at) => ({target, at})), async ({target, at}) => {
    const now = await check(io, null, target);
    if ('reason' in now) {
      failures[at] = now.reason;
      return;
    }
    const after = applyReplacements(now.tab ?? now.disk, target.edits);
    if (after === undefined) {
      failures[at] = 'changed';
    } else if (utf8Length(after) > MAX_FILE_BYTES) {
      failures[at] = 'it would be larger than 2 MB';
    } else {
      planned[at] = {target, at, backup: {before: now.disk, tab: now.tab, after}};
    }
  });
  const plan = planned.filter(p => p !== undefined);
  const failedOnes = () => targets.flatMap(({path}, at) => (failures[at] === undefined ? [] : [{path, reason: failures[at]!}]));
  const failed: ReplaceFailure[] = [];
  const result: ReplaceResult = {files: 0, occurrences: 0, failed, written: [], newer: []};
  if (!plan.length) {
    return {...result, failed: failedOnes()};
  }
  const record: JournalRecord = {
    id: `${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
    files: plan.map(p => p.target.path),
    counts: plan.map(p => p.target.edits.length),
    open: true,
  };
  // A failure here stops the replace before any file changes.
  await addRecord(io.journal, record, plan.map(p => p.backup));
  const written = new Set<number>();
  const done: (string | undefined)[] = [];
  let finished = 0;
  progress(0, plan.length);
  const writeOne = async (inside: BlockIo, {target, backup, at, n}: {target: ReplaceTarget; backup: Backup; at: number; n: number}) => {
    const {path} = target;
    const now = await check(io, inside, target);
    if ('reason' in now) {
      failures[at] = now.reason;
      return;
    }
    try {
      if ((await inside.save(path, backup.after)).conflict) {
        failures[at] = 'changed';
        return;
      }
    } catch (err) {
      failures[at] = reason(err);
      // The app's copy may hold the new text while the user's folder does not: put the old one back.
      try {
        const disk = await io.read(path);
        if (partOf(disk, backup.after)) {
          await inside.force(path, backup.before);
        }
      } catch (restoreError) {
        // The record stays, so Undo can still restore it.
        console.warn('[replace] could not restore', restoreError);
        written.add(n);
      }
      return;
    }
    written.add(n);
    done[n] = backup.after;
    result.occurrences += target.edits.length;
    try {
      if (!(await io.settle(path, backup.tab ?? backup.before, backup.after, false, target.edits))) {
        result.newer.push(path);
      }
    } catch (err) {
      console.warn('[replace] tab not refreshed', err);
    }
  };
  await inBlocks(io, plan.map((p, n) => ({...p, n})), async (inside, item) => {
    await writeOne(inside, item);
    progress(++finished, plan.length);
  });
  result.written = plan.flatMap(({target}, n) => (done[n] === undefined ? [] : [{path: target.path, after: done[n]!}]));
  result.files = result.written.length;
  result.failed = failedOnes();
  if (written.size) {
    // Backups of files that were not written stay under their numbers; Undo finds them unchanged.
    await updateRecord(io.journal, {...record, counts: record.counts.map((count, n) => (written.has(n) ? count : 0)), open: false});
  } else {
    await removeRecord(io.journal, record);
  }
  return result;
}

/** The newest replace that can still be undone: not one an Undo already went through. */
const undoable = async (io: ReplaceIo) => (await records(io.journal)).filter(r => !r.left).at(-1);

/** The old texts of the newest Undo that left changed files, kept in the journal. */
export async function leftByUndo(io: ReplaceIo): Promise<UndoResult['old']> {
  const record = (await records(io.journal)).filter(r => r.left).at(-1);
  const old: UndoResult['old'] = [];
  for (const n of record?.left ?? []) {
    const {before, tab} = await readBackup(io.journal, record!.id, n);
    old.push({path: record!.files[n], text: tab ?? before});
  }
  return old;
}

/** The newest replace that can be undone. */
export async function lastReplace(io: ReplaceIo): Promise<LastReplace | undefined> {
  const record = await undoable(io);
  if (!record) {
    return undefined;
  }
  if (!record.open) {
    const counts = record.counts.filter(Boolean);
    return {occurrences: counts.reduce((a, b) => a + b, 0), files: counts.length};
  }
  let done = 0;
  for (let n = 0; n < record.files.length; n++) {
    const {after} = await readBackup(io.journal, record.id, n);
    done += (await io.read(record.files[n]).catch(() => null)) === after ? 1 : 0;
  }
  return {occurrences: record.counts.reduce((a, b) => a + b, 0), files: record.files.length, stoppedAfter: done};
}

/** Takes back the newest replace; a file that changed since stays, and its old text is handed back. */
export const undoReplace = (io: ReplaceIo): Promise<UndoResult> => whileWriting(() => undoEach(io));

async function undoEach(io: ReplaceIo): Promise<UndoResult> {
  const result: UndoResult = {restored: 0, newer: [], failed: [], old: []};
  const record = await undoable(io);
  if (!record) {
    return result;
  }
  // Marked before the first write: an Undo that is cut short is run again with the same care.
  await updateRecord(io.journal, {...record, open: true});
  let retry = false;
  const kept: ({path: string; reason: string; text: string} | undefined)[] = [];
  const wanted = record.files.map((path, n) => ({path, n})).filter(({n}) => (record.open || record.counts[n]) && !record.restored?.includes(n));
  const settle = async (path: string, from: string, to: string, unsaved: boolean) => {
    if (!(await io.settle(path, from, to, unsaved))) {
      result.newer.push(path);
    }
  };
  await inBlocks(io, wanted, async (inside, {path, n}) => {
    const {before, tab, after} = await readBackup(io.journal, record.id, n);
    const keep = (why: string) => {
      kept[n] = {path, reason: why, text: tab ?? before};
    };
    try {
      const disk = await io.read(path);
      await io.flush(path);
      const unsaved = io.tab(path).text;
      const torn = record.open && disk !== before && disk !== after && partOf(disk, after, before);
      // Unsaved text equal to the backup's is what the app kept from before the replace.
      const edited = unsaved !== null && unsaved !== tab && unsaved !== after;
      if (disk === before) {
        // Never written, or an Undo that stopped after the app's copy: the user's folder may be behind.
        const folder = record.open ? await inside.folder(path, disk) : disk;
        if (folder !== disk) {
          if (!partOf(folder, after, before)) {
            // Someone else's newer file, never written by this replace: there is nothing to take back.
            return;
          }
          await inside.force(path, before);
        }
        if (tab !== null && unsaved === null) {
          await settle(path, disk, tab, true);
          result.restored += 1;
        }
        return;
      }
      if ((disk !== after && !torn) || edited) {
        keep('changed');
        return;
      }
      const folder = await inside.folder(path, disk);
      if (folder === disk && !torn) {
        if ((await inside.save(path, before)).conflict) {
          keep('changed');
          return;
        }
      } else if (folder === disk || (record.open && partOf(folder, after, before))) {
        await inside.force(path, before);
      } else {
        keep('changed');
        return;
      }
      result.restored += 1;
      await settle(path, unsaved ?? disk, tab ?? before, tab !== null);
    } catch (err) {
      retry ||= !(err instanceof FileError && err.code === 'NOT_FOUND');
      keep(reason(err));
    }
  });
  for (const file of kept) {
    if (file) {
      result.failed.push({path: file.path, reason: file.reason});
      result.old.push({path: file.path, text: file.text});
    }
  }
  const notRestored = wanted.filter(({n}) => kept[n]).map(({n}) => n);
  if (!notRestored.length) {
    await removeRecord(io.journal, record);
  } else if (retry) {
    // A write failed: the record stays for another try, at these files only.
    const restored = [...(record.restored ?? []), ...wanted.filter(({n}) => !kept[n]).map(({n}) => n)];
    await updateRecord(io.journal, {...record, open: true, restored});
  } else {
    // The old text of a changed file lives on in its backup.
    await updateRecord(io.journal, {...record, open: false, left: notRestored});
  }
  return result;
}

/**
 * Before the folder is synced after a stop: completes the user's copy of a file whose write was cut, so
 * the sync does not take the half file for an edit.
 */
export async function repairReplace(io: ReplaceIo): Promise<void> {
  const record = await undoable(io);
  if (!record?.open || writing) {
    return;
  }
  for (let n = 0; n < record.files.length; n++) {
    const path = record.files[n];
    const {before, after} = await readBackup(io.journal, record.id, n);
    try {
      const disk = await io.read(path);
      const folder = await io.folder(path, disk);
      // Only a half-written file: a whole old or new one is the sync's to settle, and may be someone's edit.
      if ((disk === after || disk === before) && folder !== after && folder !== before && partOf(folder, after, before)) {
        await io.force(path, disk);
      }
    } catch (err) {
      console.warn('[replace] repair failed', err);
    }
  }
}

function workspaceFile(path: string): {abs: string; uri: string} {
  const identity = getWorkspaceIdentity();
  if (!identity) {
    throw new FileError('PERM', 'no workspace');
  }
  const abs = `${posixRootPath(identity)}/${path}`;
  return {abs, uri: asFileUri(abs)};
}

/** The open tab of a workspace-relative path. */
function tabOf(path: string) {
  const identity = getWorkspaceIdentity();
  return useEditorTabs.getState().tabs.find(t => {
    try {
      return !!identity && relativeToWorkspace(identity, t.uri) === path;
    } catch {
      return false;
    }
  });
}

export function nativeReplaceIo(): ReplaceIo {
  const identity = getWorkspaceIdentity();
  if (!identity) {
    throw new FileError('PERM', 'no workspace');
  }
  const dir = `${posixRootPath(identity)}.replace`;
  const fs = require('../../specs/NativeBRCoreFS').default;
  const mirrored = identity.policy === 'mirror' && !!identity.safTreeUri;
  const save = async (path: string, text: string) => {
    const {uri} = workspaceFile(path);
    const tab = tabOf(path);
    const result = await saveActive({uri: tab?.uri ?? uri, text});
    return result.ok ? {conflict: result.conflict} : {conflict: 'untitled'};
  };
  const put = (path: string, text: string) => write({uri: workspaceFile(path).uri, text, encoding: 'utf8'});
  const io: ReplaceIo = {
    async block(job) {
      if (!mirrored) {
        await job({folder: io.folder, save, force: io.force});
        return;
      }
      // saveActive's two steps, the write and that file's sync, with the sync shared by the block.
      await mirrorBlock(mirror =>
        job({
          // Full reads only where size and time do not already say the two sides are equal.
          folder: async (path, disk) => ((await mirror.inSync(path)) ? disk : io.folder(path, disk)),
          async save(path, text) {
            await put(path, text);
            return mirror.sync(path);
          },
          async force(path, text) {
            await put(path, text);
            await mirror.push(path);
          },
        }),
      );
    },
    journal: {
      read: name => fs.posixReadText(`${dir}/${name}`),
      write: (name, text) => fs.posixWriteTextAtomic(`${dir}/${name}`, text),
      remove: name => fs.mirrorRemove(dir, name),
    },
    read: async path => (await read(workspaceFile(path).uri)).text,
    async folder(path, disk) {
      if (!mirrored) {
        return disk;
      }
      const {uri} = workspaceFile(path);
      const own = toWorkspaceUri(uri);
      if (own !== uri) {
        try {
          return (await read(own)).text;
        } catch (err) {
          // Half a character at the end of a cut write; anything else is a real failure.
          if (err instanceof FileError && err.code === 'NOT_UTF8') {
            return '';
          }
          throw err;
        }
      }
      // Another provider has no path for its documents: the bytes can only be compared.
      return (await sameOnBothSides(path)) ? disk : `${disk}\u0000`;
    },
    async force(path, text) {
      await put(path, text);
      if (mirrored) {
        const report = await pushFile(path);
        const failure = report.aborted ?? report.errors[0]?.reason;
        if (failure) {
          throw new Error(failure);
        }
      }
    },
    tab(path) {
      const tab = tabOf(path);
      const state = useEditorTabs.getState();
      return {text: (tab && state.dirty[tab.uri]?.text) ?? null, stale: !!(tab && state.stale[tab.uri])};
    },
    async flush(path) {
      if (tabOf(path)) {
        await getEditorBridge().flush();
      }
    },
    async settle(path, from, to, unsaved, edits) {
      let tab = tabOf(path);
      if (!tab && !unsaved) {
        return true;
      }
      if (!tab) {
        tab = {uri: toWorkspaceUri(workspaceFile(path).uri), name: path.slice(path.lastIndexOf('/') + 1)};
        useEditorTabs.getState().open(tab);
      }
      const {uri} = tab;
      // Read first: nothing may wait between the editor's answer and the marks, or text typed then is lost.
      const base = await baseStat(uri);
      const typed = useEditorTabs.getState().dirty[uri]?.text;
      const applied =
        (typed === undefined || typed === from) &&
        (await getEditorBridge().replaced({
          uri,
          from,
          to,
          saved: !unsaved,
          edits: edits?.map(({match, text}) => ({range: {startLine: match.line, startColumn: match.column, endLine: match.endLine, endColumn: match.endColumn}, text})),
        }));
      const tabs = useEditorTabs.getState();
      if (!applied) {
        // Its base stays the old file, so the app's handling of a change on disk speaks.
        tabs.markStale(uri);
        markDirty(uri, true);
        publishDirty(uri, true);
        return false;
      }
      tabs.saved(uri);
      markDirty(uri, unsaved);
      tabs.setBase(uri, base);
      if (unsaved) {
        tabs.setText(uri, to);
      } else {
        publishSaved(uri);
      }
      publishDirty(uri, unsaved);
      return true;
    },
  };
  return io;
}

beforeFullSync(async () => {
  if (getWorkspaceIdentity()) {
    await repairReplace(nativeReplaceIo());
  }
});
