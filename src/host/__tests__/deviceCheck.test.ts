/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {deviceIssues} from '../app';

const ok = {sdk: 34, manufacturer: 'google', notifications: true, batteryUnrestricted: true};

describe('device check', () => {
  test('a ready Pixel on Android 14 only gets the advisory child-process note', () => {
    const issues = deviceIssues(ok);
    expect(issues.map(i => i.id)).toEqual(['phantom']);
    expect(issues[0]).toMatchObject({blocking: false, fix: 'developer'});
  });

  test('notifications off and battery restricted are blocking', () => {
    const issues = deviceIssues({...ok, notifications: false, batteryUnrestricted: false});
    expect(issues.filter(i => i.blocking).map(i => i.id)).toEqual(['notifications', 'battery']);
  });

  test('HyperOS gets Xiaomi wording and the Autostart item', () => {
    const issues = deviceIssues({...ok, manufacturer: 'xiaomi', batteryUnrestricted: false});
    expect(issues.find(i => i.id === 'battery')?.detail).toMatch(/Battery saver/);
    expect(issues.map(i => i.id)).toContain('autostart');
  });

  test('Android 12 and 13 have no developer-options switch to offer', () => {
    expect(deviceIssues({...ok, sdk: 31}).find(i => i.id === 'phantom')?.fix).toBeUndefined();
  });
});

test('US4-AC1: agents on battery, unless charging or the setting already allows it', () => {
  const restricted = {...ok, batteryUnrestricted: false};
  const issues = deviceIssues(restricted, 'whenPluggedIn');
  expect(issues.find(i => i.id === 'battery')?.detail).toBe(
    'Android can pause your agents when the screen is off. Open App info, then Battery, and choose Unrestricted.',
  );
  expect(issues.find(i => i.id === 'agentsOnBattery')).toMatchObject({title: 'Agents may pause on battery', action: 'keepAwakeOnBattery', blocking: false});
  for (const other of [deviceIssues({...restricted, charging: true}, 'whenPluggedIn'), deviceIssues(restricted, 'always'), deviceIssues(restricted, 'never')]) {
    expect(other.map(i => i.id)).not.toContain('agentsOnBattery');
  }
});
