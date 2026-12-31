/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// The backups of a folder's last replaces, in private app storage beside its copy (never inside it, so
// they are not searched or mirrored). Each write is atomic and flushed; index.json is the commit mark.

export const KEPT_REPLACES = 20;
/** Files in one block: one backup file, one mirror run. */
export const BLOCK = 50;

export type JournalRecord = {
  id: string;
  /** The files to change, by workspace-relative path; `<id>.<b>.json` holds the backups of the bth block. */
  files: string[];
  /** Matches in each file. */
  counts: number[];
  /** Still writing, or restoring: a file may be half done. */
  open: boolean;
  /** An Undo that failed on a file is run again: these are done and are not touched again. */
  restored?: number[];
  /** Set by an Undo that left changed files: the record stays only for their old text. */
  left?: number[];
};

/** `before`: the saved file; `tab`: the unsaved text of its tab, or null; `after`: what was written. */
export type Backup = {before: string; tab: string | null; after: string};

export type JournalIo = {
  read(name: string): Promise<string | null>;
  /** Atomic, and on disk when it resolves. */
  write(name: string, text: string): Promise<void>;
  remove(name: string): Promise<void>;
};

const INDEX = 'index.json';
const backupName = (id: string, block: number) => `${id}.${block}.json`;

/** Oldest first. */
export async function records(io: JournalIo): Promise<JournalRecord[]> {
  const text = await io.read(INDEX);
  return text ? (JSON.parse(text) as JournalRecord[]) : [];
}

const writeIndex = (io: JournalIo, all: JournalRecord[]) => io.write(INDEX, JSON.stringify(all));

async function drop(io: JournalIo, {id, files}: JournalRecord): Promise<void> {
  for (let block = 0; block * BLOCK < files.length; block++) {
    await io.remove(backupName(id, block)).catch(() => {});
  }
}

/** Stores every backup, then the record. Only after this resolves may a file change. */
export async function addRecord(io: JournalIo, record: JournalRecord, backups: Backup[]): Promise<void> {
  for (let block = 0; block * BLOCK < backups.length; block++) {
    await io.write(backupName(record.id, block), JSON.stringify(backups.slice(block * BLOCK, (block + 1) * BLOCK)));
  }
  const all = [...(await records(io)), record];
  await writeIndex(io, all.slice(-KEPT_REPLACES));
  for (const old of all.slice(0, -KEPT_REPLACES)) {
    await drop(io, old);
  }
}

/** The block read last: its files are asked for one after another. A backup is never rewritten. */
const lastRead = new WeakMap<JournalIo, {name: string; backups: Promise<Backup[]>}>();

export async function readBackup(io: JournalIo, id: string, n: number): Promise<Backup> {
  const name = backupName(id, Math.floor(n / BLOCK));
  let cached = lastRead.get(io);
  if (cached?.name !== name) {
    cached = {
      name,
      backups: io.read(name).then(text => {
        if (text === null) {
          throw new Error('the backup is missing');
        }
        return JSON.parse(text) as Backup[];
      }),
    };
    lastRead.set(io, cached);
    // A failed read is asked again.
    cached.backups.catch(() => lastRead.delete(io));
  }
  return (await cached.backups)[n % BLOCK];
}

export async function updateRecord(io: JournalIo, record: JournalRecord): Promise<void> {
  await writeIndex(io, (await records(io)).map(r => (r.id === record.id ? record : r)));
}

export async function removeRecord(io: JournalIo, record: JournalRecord): Promise<void> {
  await writeIndex(io, (await records(io)).filter(r => r.id !== record.id));
  await drop(io, record);
}
