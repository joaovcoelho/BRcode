/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { createDecorator, getServices } from './instantiation';

export type UntitledBuffer = { uri: string; name: string };

export type IWorkingCopyService = {
  markDirty(uri: string, dirty: boolean): void;
  isDirty(uri?: string): boolean;
  openUntitled(): UntitledBuffer;
};

export const IWorkingCopyService = createDecorator<IWorkingCopyService>('workingCopyService');

// ponytail: Metro blocks vs/*; dirty set is the working-copy stand-in. Real IWorkingCopyService from vendor if Metro allowlists it.
export function registerWorkingCopy(): void {
  const dirty = new Set<string>();
  let seq = 0;
  getServices().register(IWorkingCopyService, {
    markDirty(uri, value) {
      if (value) {
        dirty.add(uri);
      } else {
        dirty.delete(uri);
      }
    },
    isDirty(uri) {
      return uri ? dirty.has(uri) : dirty.size > 0;
    },
    openUntitled() {
      seq += 1;
      const name = `Untitled-${seq}`;
      return { uri: `untitled:${name}`, name };
    },
  });
}
