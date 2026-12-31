/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {EDITOR_COMMANDS} from '../commands';

test('boot set is Save only', () => {
  expect(EDITOR_COMMANDS).toEqual([{id: 'workbench.action.files.save', title: 'Save'}]);
});
