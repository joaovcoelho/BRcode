/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// Which HTML files may run their scripts in the preview. Kept in app storage, so nothing in a project can grant it.

import type {Json} from '../core/configuration';
import {posixRootPath, toAbs} from '../core/files';
import {storageGet, storageSet} from './configuration';
import {isWorkspaceTrusted} from './extHost';
import {getWorkspaceIdentity, toFileUri} from './workspace';

const KEY = 'html.scripts';

/** Per folder: its name and, per file, the random address its page has. A revoked page never gets its address back. */
type Folders = Record<string, {name: string; files: Record<string, string>}>;
export type PageScripts = 'allowed' | 'off' | 'restricted';
/** `root` is the folder as its trust is stored: WorkspaceIdentity.posixRoot. */
export type AllowedPage = {root: string; project: string; file: string};

export const OUTSIDE_FOLDER = 'Only a file of the opened folder can be previewed.';

/** The folder and the path in it of a file that can be a page; null for a file outside the opened folder. */
export function pageOf(uri: string): AllowedPage | null {
  const identity = getWorkspaceIdentity();
  if (!identity) {
    return null;
  }
  const folder = posixRootPath(identity);
  const abs = toAbs(toFileUri(uri));
  return abs.startsWith(`${folder}/`) ? {root: identity.posixRoot, project: identity.folders[0]?.name ?? '', file: abs.slice(folder.length + 1)} : null;
}

const listeners = new Set<() => void>();
export function onPageScripts(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function folders(): Folders {
  try {
    const raw = storageGet(KEY, 'app');
    return raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? (raw as unknown as Folders) : {};
  } catch {
    return {}; // no configuration service (unit tests): nothing is allowed
  }
}

async function save(next: Folders): Promise<void> {
  await storageSet(KEY, next as unknown as Json, 'app');
  listeners.forEach(fn => fn());
}

const own = <T>(map: Record<string, T> | undefined, key: string): T | undefined => (map && Object.hasOwn(map, key) ? map[key] : undefined);

export const newPageAddress = (): string =>
  `p${Array.from({length: 4}, () => Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, '0')).join('')}.brcode.invalid`;

/** The address of an allowed page; null when its scripts are off. */
export function pageAddress(root: string, file: string): string | null {
  return (isWorkspaceTrusted(root) && own(own(folders(), root)?.files, file)) || null;
}

export function pageScripts(root: string, file: string): PageScripts {
  return !isWorkspaceTrusted(root) ? 'restricted' : pageAddress(root, file) ? 'allowed' : 'off';
}

/** Called only from the user's tap on "Allow". */
export function allowPageScripts({root, project, file}: AllowedPage): Promise<void> {
  const all = folders();
  return save({...all, [root]: {name: project, files: {...own(all, root)?.files, [file]: newPageAddress()}}});
}

export function revokePageScripts({root, file}: Pick<AllowedPage, 'root' | 'file'>): Promise<void> {
  const {[root]: folder, ...others} = folders();
  const files = {...folder?.files};
  delete files[file];
  return save(Object.keys(files).length ? {...others, [root]: {...folder, files}} : others);
}

export const allowedPages = (): AllowedPage[] =>
  Object.entries(folders()).flatMap(([root, {name, files}]) => Object.keys(files).map(file => ({root, project: name, file})));

/** A page without any of these looks the same with scripts off, so the app does not ask about it. */
export const hasScripts = (html: string): boolean => /<(script|iframe)\b|\son[a-z]+\s*=|javascript:/i.test(html);
