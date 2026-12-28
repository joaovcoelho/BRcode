/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useState} from 'react';

/** A drag handle shows it is held from finger down, before any move: spread `touch` on it. */
export function useTouched() {
  const [touched, setTouched] = useState(false);
  const off = () => setTouched(false);
  return {touched, touch: {onTouchStart: () => setTouched(true), onTouchEnd: off, onTouchCancel: off}};
}
