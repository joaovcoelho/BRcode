/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {getServices} from '../core';
import {
  IFileService,
  toWorkspaceUri,
  type FileEntryDTO,
  type ReadResultDTO,
  type StatDTO,
  type WriteRequestDTO,
} from '../core/files';
import {markMirrorDirty} from './mirror';

export type {
  FileEntryDTO,
  FileErrorCode,
  FileTypeDTO,
  ReadResultDTO,
  StatDTO,
  WriteRequestDTO,
} from '../core/files';
export {FileError, MAX_FILE_BYTES} from '../core/files';

export function list(uri: string): Promise<FileEntryDTO[]> {
  return getServices().get(IFileService).list(uri);
}

export function stat(uri: string): Promise<StatDTO> {
  return getServices().get(IFileService).stat(uri);
}

/**
 * The uri a file opens, reads and saves under: the file:// uri when a tab already has it, the
 * workspace uri of a mirrored file when a tab has that or the SAF document reads; else the file://
 * uri, because SAF cannot read or write a document that does not exist yet (terminal output,
 * node_modules, excluded folders). A read, not a stat: a provider can list a missing document as an
 * empty folder.
 * shortcut: a mirror-only file opened by file:// and later synced to SAF can still get a second tab
 * when opened from the Explorer; upgrade when the mirror reports the file as synced.
 */
export async function resolveOpenUri(uri: string, isOpen: (uri: string) => boolean): Promise<string> {
  const candidate = toWorkspaceUri(uri);
  if (candidate === uri || isOpen(uri)) {
    return uri;
  }
  if (isOpen(candidate)) {
    return candidate;
  }
  return read(candidate).then(
    () => candidate,
    () => uri,
  );
}

export function read(uri: string): Promise<ReadResultDTO> {
  return getServices().get(IFileService).read(uri);
}

export async function write(req: WriteRequestDTO): Promise<void> {
  await getServices().get(IFileService).write(req);
  markMirrorDirty();
}

export async function create(dirUri: string, name: string) {
  const entry = await getServices().get(IFileService).create(dirUri, name);
  markMirrorDirty();
  return entry;
}

export async function mkdir(dirUri: string, name: string) {
  const entry = await getServices().get(IFileService).mkdir(dirUri, name);
  markMirrorDirty();
  return entry;
}
