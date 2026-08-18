/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bootServices, disposeServices, getServices} from '../instantiation';
import {IWorkspaceContextService, registerWorkspace} from '../workspace';

describe('registerWorkspace', () => {
  afterEach(() => {
    disposeServices();
  });

  test('locator exposes IWorkspaceContextService', () => {
    bootServices();
    registerWorkspace();
    expect(getServices().get(IWorkspaceContextService).getWorkspace()).toBeNull();
  });
});
