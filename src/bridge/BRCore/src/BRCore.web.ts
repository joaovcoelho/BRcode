/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import { registerWebModule, NativeModule } from 'expo';

// Web fallback stub: all real bridge functionality is provided via JSI/C++ on native platforms.
class BRCore extends NativeModule {}

export default registerWebModule(BRCore, 'BRCore');
