/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {createDecorator, getServices} from './instantiation';
import {getPublishedIdentity} from './workspace';

export type FileTypeDTO = 'file' | 'directory' | 'unknown';

export type StatDTO = {
  uri: string;
  type: FileTypeDTO;
  mtime: number;
  ctime: number;
  size: number;
};

export type FileEntryDTO = {
  uri: string;
  name: string;
  type: FileTypeDTO;
};

export type ReadResultDTO = {
  uri: string;
  encoding: 'utf8';
  text: string;
};

export type WriteRequestDTO = {
  uri: string;
  text: string;
  encoding: 'utf8';
};

export type FileErrorCode =
  | 'NOT_FOUND'
  | 'NOT_UTF8'
  | 'OVERSIZE'
  | 'BUSY'
  | 'PERM'
  | 'FOREIGN'
  | 'IO';

export class FileError extends Error {
  constructor(
    readonly code: FileErrorCode,
    message: string,
    readonly uri?: string,
  ) {
    super(message);
    this.name = 'FileError';
  }
}

export type PosixFs = {
  list(abs: string): Promise<Array<{name: string; isDirectory: boolean}>>;
  read(abs: string): Promise<string>;
  write(abs: string, text: string): Promise<void>;
  stat(abs: string): Promise<{type: FileTypeDTO; mtime: number; ctime: number; size: number}>;
  mkdir(abs: string): Promise<void>;
  exists(abs: string): boolean;
  remove(abs: string): Promise<void>;
};

export type SafFs = {
  listChildren: (treeUri: string, dirUri: string) => Promise<Array<{name: string; uri: string; isDirectory: boolean}>>;
  readFile: (treeUri: string, fileUri: string) => Promise<string>;
  writeFile: (treeUri: string, fileUri: string, contents: string) => Promise<void>;
  createFile: (treeUri: string, dirUri: string, name: string) => Promise<{name: string; uri: string; isDirectory: boolean}>;
  createDirectory?: (
    treeUri: string,
    dirUri: string,
    name: string,
  ) => Promise<{name: string; uri: string; isDirectory: boolean}>;
  deleteEntry: (treeUri: string, uri: string) => Promise<void>;
};

export const MAX_FILE_BYTES = 2 * 1024 * 1024;

export interface IFileService {
  list(uri: string): Promise<FileEntryDTO[]>;
  stat(uri: string): Promise<StatDTO>;
  read(uri: string): Promise<ReadResultDTO>;
  write(req: WriteRequestDTO): Promise<void>;
  create(dirUri: string, name: string): Promise<FileEntryDTO>;
  mkdir(dirUri: string, name: string): Promise<FileEntryDTO>;
  remove(uri: string): Promise<void>;
}

export const IFileService = createDecorator<IFileService>('fileService');

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export function toAbs(uri: string): string {
  return uri.startsWith('file://') ? safeDecode(uri.slice('file://'.length)) : uri;
}

/** Absolute posixRoot path without a trailing slash. */
export function posixRootPath(identity: {posixRoot: string}): string {
  return toAbs(identity.posixRoot).replace(/\/+$/, '');
}

export function asFileUri(abs: string): string {
  if (abs.startsWith('file://')) {
    return abs;
  }
  return `file://${abs.startsWith('/') ? abs : `/${abs}`}`;
}

const EXTERNAL_STORAGE_TREE = /^content:\/\/com\.android\.externalstorage\.documents\/tree\/([^/]+)$/;

/**
 * The workspace uri (tab, dirty and save key) of a file:// uri inside the mirror; any other uri comes
 * back unchanged.
 * shortcut: only the external-storage provider has path-based document ids, so other providers
 * keep the file:// uri; upgrade when a provider can map a path to a document id.
 */
export function toWorkspaceUri(uri: string): string {
  const identity = getPublishedIdentity();
  const treeId = identity?.safTreeUri?.match(EXTERNAL_STORAGE_TREE)?.[1];
  if (!identity?.safTreeUri || !treeId || identity.policy !== 'mirror' || !uri.startsWith('file://')) {
    return uri;
  }
  const root = posixRootPath(identity);
  const abs = toAbs(uri);
  if (!abs.startsWith(`${root}/`) || abs.split('/').includes('..')) {
    return uri;
  }
  const base = safeDecode(treeId);
  // A volume-root tree id ends with ':' and its children follow it without a slash.
  const docId = `${base}${base.endsWith(':') ? '' : '/'}${abs.slice(root.length + 1)}`;
  return `${identity.safTreeUri}/document/${encodeURIComponent(docId)}`;
}

export function memoryPosix(root: string): PosixFs {
  const files = new Map<string, string>();
  const dirs = new Set<string>([norm(root)]);
  const now = () => Date.now();

  return {
    async list(abs) {
      const dir = norm(abs);
      if (!dirs.has(dir)) {
        throw new FileError('NOT_FOUND', 'not found', abs);
      }
      const kids: Array<{name: string; isDirectory: boolean}> = [];
      for (const d of dirs) {
        if (parentOf(d) === dir) {
          kids.push({name: basename(d), isDirectory: true});
        }
      }
      for (const f of files.keys()) {
        if (parentOf(f) === dir) {
          kids.push({name: basename(f), isDirectory: false});
        }
      }
      return kids;
    },
    async read(abs) {
      const path = norm(abs);
      if (!files.has(path)) {
        throw new FileError('NOT_FOUND', 'not found', abs);
      }
      return files.get(path) as string;
    },
    async write(abs, text) {
      const path = norm(abs);
      dirs.add(parentOf(path));
      files.set(path, text);
    },
    async stat(abs) {
      const path = norm(abs);
      if (dirs.has(path)) {
        return {type: 'directory', mtime: now(), ctime: now(), size: 0};
      }
      if (files.has(path)) {
        const text = files.get(path) as string;
        return {type: 'file', mtime: now(), ctime: now(), size: utf8Bytes(text)};
      }
      throw new FileError('NOT_FOUND', 'not found', abs);
    },
    async mkdir(abs) {
      dirs.add(norm(abs));
    },
    exists(abs) {
      const path = norm(abs);
      return dirs.has(path) || files.has(path);
    },
    async remove(abs) {
      const path = norm(abs);
      files.delete(path);
      dirs.delete(path);
      for (const f of [...files.keys()]) {
        if (f.startsWith(`${path}/`)) {
          files.delete(f);
        }
      }
      for (const d of [...dirs]) {
        if (d.startsWith(`${path}/`)) {
          dirs.delete(d);
        }
      }
    },
  };
}

let allowedFolders: string[] = [];

/** App-private folders outside the workspace whose files the editor may open and save: the user's skills. */
export function allowFolders(folders: string[]): void {
  allowedFolders = folders.map(norm);
}

let allowedFile: (abs: string) => boolean = () => false;

/** Single files outside the workspace that the editor may open and save: see host/ssh/editorFiles.ts. */
export function allowFiles(rule: (abs: string) => boolean): void {
  allowedFile = rule;
}

export function inAllowedFolder(uri: string): boolean {
  const abs = uri.startsWith('file://') || uri.startsWith('/') ? norm(toAbs(uri)) : '';
  return !abs.split('/').includes('..') && (allowedFile(abs) || allowedFolders.some(folder => abs.startsWith(`${folder}/`)));
}

export class FileService implements IFileService {
  constructor(
    private readonly saf: SafFs,
    private readonly posix: PosixFs,
  ) {}

  async list(uri: string): Promise<FileEntryDTO[]> {
    const target = this.locate(uri);
    if (target.kind === 'posix') {
      await this.ensurePosixRoot();
      const kids = await this.posix.list(target.abs);
      return sortEntries(
        kids.map(k => ({
          uri: asFileUri(`${target.abs}/${k.name}`),
          name: k.name,
          type: k.isDirectory ? 'directory' : 'file',
        })),
      );
    }
    const kids = await this.saf.listChildren(target.tree, target.doc);
    return sortEntries(
      kids.map(k => ({
        uri: k.uri,
        name: k.name,
        type: k.isDirectory ? 'directory' : 'file',
      })),
    );
  }

  async stat(uri: string): Promise<StatDTO> {
    const target = this.locate(uri);
    if (target.kind === 'posix') {
      const s = await this.posix.stat(target.abs);
      return {uri, ...s};
    }
    try {
      const kids = await this.saf.listChildren(target.tree, target.doc);
      if (kids) {
        return {uri, type: 'directory', mtime: 0, ctime: 0, size: 0};
      }
    } catch {
      // file
    }
    const text = await this.readChecked(uri, () => this.saf.readFile(target.tree, target.doc));
    return {uri, type: 'file', mtime: 0, ctime: 0, size: utf8Bytes(text)};
  }

  async read(uri: string): Promise<ReadResultDTO> {
    const target = this.locate(uri);
    const text = await this.readChecked(uri, () =>
      target.kind === 'posix' ? this.posix.read(target.abs) : this.saf.readFile(target.tree, target.doc),
    );
    return {uri, encoding: 'utf8', text};
  }

  async write(req: WriteRequestDTO): Promise<void> {
    if (req.encoding !== 'utf8') {
      throw new FileError('NOT_UTF8', 'utf8 only', req.uri);
    }
    const bytes = utf8Bytes(req.text);
    if (bytes > MAX_FILE_BYTES) {
      throw new FileError('OVERSIZE', 'file larger than 2 MiB', req.uri);
    }
    const target = this.locate(req.uri);
    if (target.kind === 'posix') {
      await this.ensurePosixRoot();
      await this.posix.mkdir(parentOf(target.abs));
      await this.posix.write(target.abs, req.text);
      return;
    }
    await this.saf.writeFile(target.tree, target.doc, req.text);
  }

  async create(dirUri: string, name: string): Promise<FileEntryDTO> {
    const target = this.locate(dirUri);
    if (target.kind === 'posix') {
      const abs = `${target.abs}/${name}`;
      await this.posix.write(abs, '');
      return {uri: asFileUri(abs), name, type: 'file'};
    }
    const created = await this.saf.createFile(target.tree, target.doc, name);
    return {
      uri: created.uri,
      name: created.name,
      type: created.isDirectory ? 'directory' : 'file',
    };
  }

  async mkdir(dirUri: string, name: string): Promise<FileEntryDTO> {
    const target = this.locate(dirUri);
    if (target.kind === 'posix') {
      const abs = `${target.abs}/${name}`;
      await this.posix.mkdir(abs);
      return {uri: asFileUri(abs), name, type: 'directory'};
    }
    if (!this.saf.createDirectory) {
      throw new FileError('IO', 'mkdir unsupported', dirUri);
    }
    const created = await this.saf.createDirectory(target.tree, target.doc, name);
    return {uri: created.uri, name: created.name, type: 'directory'};
  }

  async remove(uri: string): Promise<void> {
    const target = this.locate(uri);
    if (target.kind === 'posix') {
      await this.posix.remove(target.abs);
      return;
    }
    await this.saf.deleteEntry(target.tree, target.doc);
  }

  private async ensurePosixRoot(): Promise<void> {
    const identity = getPublishedIdentity();
    if (!identity) {
      return;
    }
    const root = norm(toAbs(identity.posixRoot));
    if (!this.posix.exists(root)) {
      await this.posix.mkdir(root);
    }
  }

  // Native rejects a binary or oversize file with a bare Error; callers (search) skip only a FileError.
  private async readChecked(uri: string, read: () => Promise<string>): Promise<string> {
    try {
      const text = await read();
      if (utf8Bytes(text) > MAX_FILE_BYTES) {
        throw new FileError('OVERSIZE', 'file larger than 2 MiB', uri);
      }
      return text;
    } catch (err) {
      if (err instanceof FileError) {
        throw err;
      }
      const message = err instanceof Error ? err.message : String(err);
      // React Native puts the Kotlin reject code in `code`, not in the message.
      const reason = `${(err as {code?: unknown} | null)?.code ?? ''} ${message}`;
      if (reason.includes('BINARY') || reason.includes('non-utf8')) {
        throw new FileError('NOT_UTF8', message, uri);
      }
      if (reason.includes('OVERSIZE')) {
        throw new FileError('OVERSIZE', message, uri);
      }
      throw new FileError(reason.includes('ENOENT') ? 'NOT_FOUND' : 'IO', message, uri);
    }
  }

  private locate(uri: string): {kind: 'posix'; abs: string} | {kind: 'saf'; tree: string; doc: string} {
    const identity = getPublishedIdentity();
    if (!identity) {
      throw new FileError('PERM', 'no workspace', uri);
    }
    if (uri.startsWith('file://') || uri.startsWith('/')) {
      const abs = norm(toAbs(uri));
      const root = norm(toAbs(identity.posixRoot));
      if ((abs !== root && !abs.startsWith(`${root}/`) && !inAllowedFolder(abs)) || abs.split('/').includes('..')) {
        throw new FileError('FOREIGN', 'outside posixRoot', uri);
      }
      return {kind: 'posix', abs};
    }
    if (!identity.safTreeUri) {
      throw new FileError('FOREIGN', 'no SAF tree', uri);
    }
    if (!underSaf(identity.safTreeUri, uri)) {
      throw new FileError('FOREIGN', 'outside SAF tree', uri);
    }
    return {kind: 'saf', tree: identity.safTreeUri, doc: uri};
  }
}

export function registerFiles(init?: {saf?: SafFs; posix?: PosixFs}): void {
  const identity = getPublishedIdentity();
  const posixRoot = identity ? toAbs(identity.posixRoot) : '/tmp/brcode-posix';
  getServices().register(
    IFileService,
    new FileService(
      init?.saf ?? nativeSaf(),
      init?.posix ?? nativePosix() ?? memoryPosix(posixRoot),
    ),
  );
}

function nativePosix(): PosixFs | null {
  try {
    const native = require('../../specs/NativeBRCoreFS').default as SafFs;
    return {
      async list(abs) {
        const uri = asFileUri(abs);
        const kids = await native.listChildren(uri, uri);
        return kids.map(k => ({name: k.name, isDirectory: k.isDirectory}));
      },
      async read(abs) {
        const uri = asFileUri(abs);
        return native.readFile(uri, uri);
      },
      async write(abs, text) {
        const uri = asFileUri(abs);
        await native.writeFile(uri, uri, text);
      },
      async stat(abs) {
        const uri = asFileUri(abs);
        try {
          await native.listChildren(uri, uri);
          return {type: 'directory', mtime: 0, ctime: 0, size: 0};
        } catch {
          const text = await native.readFile(uri, uri);
          return {type: 'file', mtime: 0, ctime: 0, size: utf8Bytes(text)};
        }
      },
      async mkdir(abs) {
        const parent = parentOf(abs);
        const name = basename(abs);
        if (!native.createDirectory) {
          throw new FileError('IO', 'mkdir unsupported', asFileUri(abs));
        }
        await native.createDirectory(asFileUri(parent), asFileUri(parent), name);
      },
      exists() {
        return true;
      },
      async remove(abs) {
        const uri = asFileUri(abs);
        await native.deleteEntry(uri, uri);
      },
    };
  } catch {
    return null;
  }
}

function nativeSaf(): SafFs {
  try {
    return require('../../specs/NativeBRCoreFS').default;
  } catch {
    return {
      listChildren: async () => [],
      readFile: async () => {
        throw new FileError('IO', 'no native fs');
      },
      writeFile: async () => {
        throw new FileError('IO', 'no native fs');
      },
      createFile: async (_t, _d, name) => ({name, uri: name, isDirectory: false}),
      createDirectory: async (_t, _d, name) => ({name, uri: name, isDirectory: true}),
      deleteEntry: async () => {
        throw new FileError('IO', 'no native fs');
      },
    };
  }
}

function underSaf(tree: string, doc: string): boolean {
  if (doc === tree || doc.startsWith(`${tree}/`) || doc.startsWith(`${tree}%2F`)) {
    return true;
  }
  if (doc.startsWith('brcode-saf:')) {
    return true;
  }
  const treeId = tree.match(/\/tree\/([^/]+)/)?.[1];
  if (!treeId) {
    return doc.includes(tree);
  }
  const decoded = decodeURIComponent(treeId);
  return doc.includes(treeId) || doc.includes(decoded);
}

function utf8Bytes(text: string): number {
  return unescape(encodeURIComponent(text)).length;
}

function norm(path: string): string {
  const trimmed = path.replace(/\/+$/, '');
  return trimmed.length === 0 ? '/' : trimmed;
}

function parentOf(path: string): string {
  const i = path.lastIndexOf('/');
  return i <= 0 ? '/' : path.slice(0, i);
}

function basename(path: string): string {
  const i = path.lastIndexOf('/');
  return i < 0 ? path : path.slice(i + 1);
}

function sortEntries(entries: FileEntryDTO[]): FileEntryDTO[] {
  return entries.sort((a, b) => {
    if (a.type !== b.type) {
      return a.type === 'directory' ? -1 : 1;
    }
    return a.name.localeCompare(b.name, undefined, {sensitivity: 'base'});
  });
}
