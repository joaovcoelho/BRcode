/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {
  InstantiationService,
  ServiceCollection,
  createDecorator,
} from '../instantiation';

const IProbe = createDecorator<{n: number}>('probe');

test('ServiceCollection register + InstantiationService get', () => {
  const collection = new ServiceCollection();
  const locator = new InstantiationService(collection);
  locator.register(IProbe, {n: 1});
  expect(locator.get(IProbe)).toEqual({n: 1});
  expect(collection.get(IProbe)).toEqual({n: 1});
});
