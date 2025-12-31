/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import { requireNativeView } from 'expo';
import * as React from 'react';

import { BRCoreViewProps } from './brcore.types';

const NativeView: React.ComponentType<BRCoreViewProps> =
  requireNativeView('brcore');

export default function BRCoreView(props: BRCoreViewProps) {
  return <NativeView {...props} />;
}
