/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {CodegenTypes, HostComponent, ViewProps} from 'react-native';
import {codegenNativeComponent} from 'react-native';

/** Termux terminal-view rendering an existing NativeBRCorePty session (T1). */
export interface NativeProps extends ViewProps {
  sessionId: string;
  /** False while the panel is closed: the view drops focus and hides the soft keyboard. */
  editable?: CodegenTypes.WithDefault<boolean, true>;
  /** ExtraKeys sticky Ctrl: applies to the next key typed into the view. */
  ctrlArmed?: boolean;
  /** VS Code Light Modern terminal colours instead of Dark Modern. */
  light?: boolean;
  /** The armed Ctrl was applied; JS disarms its key. */
  onCtrlUsed?: CodegenTypes.DirectEventHandler<null>;
  /** The view gained or lost Android focus. */
  onFocusChange?: CodegenTypes.DirectEventHandler<Readonly<{focused: boolean}>>;
}

export default codegenNativeComponent<NativeProps>('BRTerminalView') as HostComponent<NativeProps>;
