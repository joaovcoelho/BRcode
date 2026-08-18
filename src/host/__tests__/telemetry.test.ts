/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {ITelemetryService, NullTelemetryService, TELEMETRY_DEFAULT, TELEMETRY_SETTING_ID} from '../telemetry';
import {bootServices, disposeServices, getServices} from '../../core';

test('telemetry is off / NONE on a fresh install', () => {
  expect(TELEMETRY_SETTING_ID).toBe('telemetry.telemetryLevel');
  expect(TELEMETRY_DEFAULT).toBe('off');
  expect(new NullTelemetryService().telemetryLevel).toBe('NONE');
  const locator = bootServices();
  expect(locator.get(ITelemetryService).telemetryLevel).toBe('NONE');
  expect(getServices().get(ITelemetryService)).toBe(locator.get(ITelemetryService));
  disposeServices();
});
