/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useEffect, useReducer } from 'react';
import { onConfigurationChange } from '../../host/configuration';

/** Re-renders the caller after every configuration write, so it can read getConfiguration inline. */
export function useConfigVersion(): void {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => onConfigurationChange(bump), []);
}
