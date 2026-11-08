/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {panelShown, whenScreenFree} from '../panels';

test('an extension prompt waits until every app panel is closed', async () => {
  const closeDeviceCheck = panelShown();
  const closePalette = panelShown();
  let free = false;
  const waiting = whenScreenFree().then(() => {
    free = true;
  });
  closeDeviceCheck();
  await Promise.resolve();
  expect(free).toBe(false);
  closePalette();
  await waiting;
  expect(free).toBe(true);
});

test('with no panel open the prompt shows at once', async () => {
  await expect(whenScreenFree()).resolves.toBeUndefined();
});
