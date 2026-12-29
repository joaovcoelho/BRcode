/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {signalOf} from '../webviewSignals';

const REST = '/x/logo.svg';

test.each([
  ['the resting icon', {icon: REST}, undefined],
  ['pending', {icon: '/x/logo-pending.svg'}, 'waiting'],
  ['pending, already looked at', {icon: '/x/logo-pending.svg', seenIcon: '/x/logo-pending.svg'}, 'waiting'],
  ['done', {icon: '/x/logo-done.svg'}, 'finished'],
  ['done, already looked at', {icon: '/x/logo-done.svg', seenIcon: '/x/logo-done.svg'}, undefined],
  ['US3-AC8: an icon with no known word', {icon: '/x/logo-blue.svg'}, 'activity'],
  ['a word inside another word', {icon: '/x/abandoned.svg'}, 'activity'],
  ['a built-in icon name', {icon: 'bell-dot'}, 'activity'],
  ['a badge', {icon: REST, badge: 2}, 'activity'],
  ['a badge already looked at', {icon: REST, badge: 2, seenBadge: 2}, undefined],
  ['US3-AC6: no icon and no badge', {icon: undefined, restIcon: undefined}, undefined],
])('%s', (_case, state, expected) => {
  expect(signalOf({restIcon: REST, ...state})).toBe(expected);
});
