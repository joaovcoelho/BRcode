/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {ChromeTokens} from '../../host/themes';

/** The border every boxed button, item and card shares, so all screens match (owner choice 12-26). */
export const box = (tokens: ChromeTokens) => ({borderWidth: 1, borderColor: tokens.fgMuted});
