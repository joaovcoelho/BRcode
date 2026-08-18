/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {createDecorator, getServices} from './instantiation';

export type MarkerSeverity = 'error' | 'warning' | 'info' | 'hint';

export type MarkerDTO = {
  severity: MarkerSeverity;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
  message: string;
  source?: string;
};

export type IMarkerService = {
  set(uri: string, items: MarkerDTO[]): void;
  get(uri?: string): MarkerDTO[];
  clear(uri?: string): void;
};

export const IMarkerService = createDecorator<IMarkerService>('markerService');

// ponytail: no IMarkerService from vendor; Host set is the stand-in until rpcProtocol.
export function registerMarkers(): void {
  const byUri = new Map<string, MarkerDTO[]>();
  getServices().register(IMarkerService, {
    set(uri, items) {
      byUri.set(uri, items);
    },
    get(uri) {
      if (uri) {
        return byUri.get(uri) ?? [];
      }
      const all: MarkerDTO[] = [];
      for (const items of byUri.values()) {
        all.push(...items);
      }
      return all;
    },
    clear(uri) {
      if (uri) {
        byUri.delete(uri);
      } else {
        byUri.clear();
      }
    },
  });
}
