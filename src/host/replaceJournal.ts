/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// The backups of a folder's last replaces, in private app storage beside its copy (never inside it, so
// they are not searched or mirrored). Each write is atomic and flushed; index.json is the commit mark.

export const KEPT_REPLACES = 20;

export type JournalRecord = {
  id: string;
  /** The files to change, by workspace-relative path; `<id>.<n>.json` holds the backup of the nth. */
  files: string[];
  /** Matches in each file. */
  counts: number[];
  /** Still writing, or restoring: a file may be half done. */
  open: boolean;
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
const backupName = (id: string, n: number) => `${id}.${n}.json`;

/** Oldest first. */
export async function records(io: JournalIo): Promise<JournalRecord[]> {
  const text = await io.read(INDEX);
  return text ? (JSON.parse(text) as JournalRecord[]) : [];
}

const writeIndex = (io: JournalIo, all: JournalRecord[]) => io.write(INDEX, JSON.stringify(all));

async function drop(io: JournalIo, {id, files}: JournalRecord): Promise<void> {
  for (let n = 0; n < files.length; n++) {
    await io.remove(backupName(id, n)).catch(() => {});
  }
}

/** Stores every backup, then the record. Only after this resolves may a file change. */
export async function addRecord(io: JournalIo, record: JournalRecord, backups: Backup[]): Promise<void> {
  for (let n = 0; n < backups.length; n++) {
    await io.write(backupName(record.id, n), JSON.stringify(backups[n]));
  }
  const all = [...(await records(io)), record];
  await writeIndex(io, all.slice(-KEPT_REPLACES));
  for (const old of all.slice(0, -KEPT_REPLACES)) {
    await drop(io, old);
  }
}

export async function readBackup(io: JournalIo, id: string, n: number): Promise<Backup> {
  const text = await io.read(backupName(id, n));
  if (text === null) {
    throw new Error('the backup is missing');
  }
  return JSON.parse(text) as Backup;
}

export async function updateRecord(io: JournalIo, record: JournalRecord): Promise<void> {
  await writeIndex(io, (await records(io)).map(r => (r.id === record.id ? record : r)));
}

export async function removeRecord(io: JournalIo, record: JournalRecord): Promise<void> {
  await writeIndex(io, (await records(io)).filter(r => r.id !== record.id));
  await drop(io, record);
}
