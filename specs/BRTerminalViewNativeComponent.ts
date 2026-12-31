/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type * as React from 'react';
import type {CodegenTypes, HostComponent, ViewProps} from 'react-native';
import {codegenNativeCommands, codegenNativeComponent} from 'react-native';

/** Termux terminal-view rendering an existing NativeBRCorePty session (T1). */
export interface NativeProps extends ViewProps {
  sessionId: string;
  /** False while the panel is closed: the view drops focus and hides the soft keyboard. */
  editable?: CodegenTypes.WithDefault<boolean, true>;
  /** Sticky modifiers of the extra-keys bar: they apply to keys typed into the view. */
  ctrlArmed?: boolean;
  altArmed?: boolean;
  shiftArmed?: boolean;
  /** Modifiers that stay after a key. Bits: 1 Ctrl, 2 Alt, 4 Shift. */
  lockedMods?: CodegenTypes.WithDefault<CodegenTypes.Int32, 0>;
  /** The theme's terminal colours as #rrggbb, comma separated: foreground, background, cursor, then the 16 ANSI colours. */
  palette?: string;
  /** brcode.keyboard.openOn: the tap that asks for the keyboard. */
  openOn?: CodegenTypes.WithDefault<'doubleTap' | 'singleTap', 'doubleTap'>;
  /** The openOn gesture happened; the app's keyboard controller opens the keyboard. */
  onOpenKeyboard?: CodegenTypes.DirectEventHandler<null>;
  /** A single tap left the keyboard down (openOn doubleTap); `y` is the tap's window y in dp. */
  onTapHint?: CodegenTypes.DirectEventHandler<Readonly<{y: CodegenTypes.Double}>>;
  /** A key used the armed modifiers; JS disarms them. */
  onCtrlUsed?: CodegenTypes.DirectEventHandler<null>;
  /** The view gained or lost Android focus. */
  onFocusChange?: CodegenTypes.DirectEventHandler<Readonly<{focused: boolean}>>;
}

interface NativeCommands {
  /** A key through Termux's handleKeyCode. `keyCode`: Android KeyEvent; `mods`: the lockedMods bits. */
  sendKey: (
    viewRef: React.ElementRef<HostComponent<NativeProps>>,
    keyCode: CodegenTypes.Int32,
    mods: CodegenTypes.Int32,
  ) => void;
  /** Takes the focus and fires onOpenKeyboard, as the openOn gesture does. */
  openKeyboard: (viewRef: React.ElementRef<HostComponent<NativeProps>>) => void;
}

export const Commands = codegenNativeCommands<NativeCommands>({supportedCommands: ['sendKey', 'openKeyboard']});

export default codegenNativeComponent<NativeProps>('BRTerminalView') as HostComponent<NativeProps>;
