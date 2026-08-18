/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {
  ICommandService,
  ILogService,
  ITelemetryService,
  bootServices,
  createDecorator,
  disposeServices,
  getServices,
} from '../instantiation';

const IProbe = createDecorator<{n: number}>('probe');

describe('G-HOST-BOOT InstantiationService', () => {
  afterEach(() => {
    disposeServices();
  });

  test('bootServices registers log, command, and telemetry locators', () => {
    const locator = bootServices();
    expect(locator.source).toBe('vs/platform/instantiation');
    expect(locator.get(ILogService)).toBeDefined();
    expect(locator.get(ICommandService)).toBeDefined();
    expect(locator.get(ITelemetryService).telemetryLevel).toBe('NONE');
    expect(getServices()).toBe(locator);
  });

  test('register + get round-trip', () => {
    const locator = bootServices();
    locator.register(IProbe, {n: 1});
    expect(locator.get(IProbe)).toEqual({n: 1});
  });
});
