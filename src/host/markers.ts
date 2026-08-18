/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {getServices} from '../core';
import {IMarkerService, type MarkerDTO} from '../core/markers';

export type {MarkerDTO};

const listeners = new Set<() => void>();

function notify(): void {
  for (const fn of listeners) {
    fn();
  }
}

export function subscribeMarkers(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function markersAvailable(): boolean {
  try {
    getServices().get(IMarkerService);
    return true;
  } catch {
    return false;
  }
}

export function listMarkers(uri?: string): MarkerDTO[] {
  try {
    return getServices().get(IMarkerService).get(uri);
  } catch {
    return [];
  }
}

export function setMarkers(uri: string, items: MarkerDTO[]): void {
  getServices().get(IMarkerService).set(uri, items);
  notify();
}

export function clearMarkers(uri?: string): void {
  try {
    getServices().get(IMarkerService).clear(uri);
    notify();
  } catch {
    // fail closed
  }
}
