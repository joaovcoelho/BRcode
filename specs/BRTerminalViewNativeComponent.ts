/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {HostComponent, ViewProps} from 'react-native';
import {codegenNativeComponent} from 'react-native';

/** Termux terminal-view rendering an existing NativeBRCorePty session (T1). */
export interface NativeProps extends ViewProps {
  sessionId: string;
}

export default codegenNativeComponent<NativeProps>('BRTerminalView') as HostComponent<NativeProps>;
