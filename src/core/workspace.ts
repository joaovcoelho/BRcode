/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {createDecorator, getServices} from './instantiation';

export type WorkspaceFolderDTO = {
  uri: string;
  name: string;
  index: number;
};

export type WorkspaceIdentity = {
  id: string;
  folders: WorkspaceFolderDTO[];
  posixRoot: string;
  safTreeUri: string | null;
  policy: 'mirror' | 'posix-direct';
};

export type IWorkspaceContextService = {
  getWorkspace(): {id: string; folders: WorkspaceFolderDTO[]} | null;
};

export const IWorkspaceContextService =
  createDecorator<IWorkspaceContextService>('contextService');

let published: WorkspaceIdentity | null = null;

export function getPublishedIdentity(): WorkspaceIdentity | null {
  return published;
}

export function setPublishedIdentity(next: WorkspaceIdentity | null): void {
  published = next;
}

export function registerWorkspace(): void {
  getServices().register(IWorkspaceContextService, {
    getWorkspace: () =>
      published ? {id: published.id, folders: published.folders} : null,
  });
}
