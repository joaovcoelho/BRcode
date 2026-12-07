/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {getServices} from '../core';
import {userSettingsFile} from '../core/configuration';
import {
  IFileService,
  toAbs,
  type FileEntryDTO,
  type ReadResultDTO,
  type StatDTO,
  type WriteRequestDTO,
} from '../core/files';
import {reloadUserSettings} from './configuration';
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

export function read(uri: string): Promise<ReadResultDTO> {
  return getServices().get(IFileService).read(uri);
}

export async function write(req: WriteRequestDTO): Promise<void> {
  await getServices().get(IFileService).write(req);
  markMirrorDirty();
  if (toAbs(req.uri) === userSettingsFile()) {
    await reloadUserSettings();
  }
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
