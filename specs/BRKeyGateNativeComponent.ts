/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {HostComponent, ViewProps} from 'react-native';
import {codegenNativeComponent} from 'react-native';

/** A view that keeps the keys of a physical keyboard away from the input method, which would open for them. */
export interface NativeProps extends ViewProps {
  active?: boolean;
}

export default codegenNativeComponent<NativeProps>('BRKeyGate') as HostComponent<NativeProps>;
