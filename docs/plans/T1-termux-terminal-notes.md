# T1: Termux terminal renderer, design notes

Date: 2026-10-19. Branch `feat/ui-termux-terminal`.

Goal: replace the line-mode renderer (`src/ui/terminal.ts` screen, `src/ui/TerminalView.tsx`) with
Termux's `terminal-emulator` + `terminal-view` (Apache-2.0) so full-screen TUIs (vi, htop, less,
agent TUIs) work, with touch selection, pinch zoom and scrollback. The rest of termux-app is GPLv3
and is not used.

## Decisions

1. **Dependency: pinned JitPack artifact, not vendored sources.**
   `com.github.termux.termux-app:terminal-view:v0.118.3` (pulls `terminal-emulator` of the same
   tag). The artifact resolves, both AARs are unmodified upstream builds, and vendoring would add
   about 7k lines of Java to review. The JitPack repo in `android/app/build.gradle` is scoped with
   `includeGroup` so it can serve nothing else. If JitPack ever becomes a problem, vendor the two
   modules' `src/main` into `android/app/src/main/java/com/termux/` (keep the Apache headers and
   mark changes); the code that touches them does not change.

2. **BRcode keeps owning the PTY.** `TerminalSession` normally forks its own shell in
   `initializeEmulator()`. `TermBridge` (`android/app/src/main/java/com/termux/terminal/TermBridge.kt`)
   sits in package `com.termux.terminal` to reach the package-private fields of the pinned
   version and:
   - sets `mEmulator` up front, so `updateSize()` never reaches `initializeEmulator()`;
   - sets `mShellPid` (so `write()` accepts input) and, by reflection, `mTerminalFileDescriptor`
     to BRcode's PTY master, so TerminalView resizes call `TIOCSWINSZ` on the real PTY;
   - runs one writer thread draining `mTerminalToProcessIOQueue` into the PTY output stream;
   - is fed from the existing reader thread in `NativeBRCorePtyModule.Session` through
     `mProcessToTerminalIOQueue` + `mMainThreadHandler`, so `TerminalEmulator.append()` runs on the
     main thread exactly as in Termux. A full 4 KiB queue blocks the reader, which back-pressures
     the shell;
   - on exit appends `[exit N]`, marks the session dead and points the fd field at -1. It never
     calls `cleanupResources()`, which would close BRcode's fd.
   A version bump must re-read `TerminalSession.java` (the class comment says so).

3. **Session-level emulator.** The emulator lives on the PTY session, not on the view. The first
   `BRTerminalView` that binds a session id creates the bridge; output printed before that is
   replayed from a raw byte buffer (last 128 to 256 KiB). Switching panel tabs unmounts the view,
   but the emulator keeps receiving output, so scrollback survives.

4. **Fabric component.** `specs/BRTerminalViewNativeComponent.ts` (`codegenNativeComponent`,
   prop `sessionId`), codegen `type` switched from `modules` to `all`. `BRTerminalViewManager`
   implements the generated `BRTerminalViewManagerInterface`, is registered by `BRCorePtyPackage`,
   and uses Termux's `TerminalView` directly (it is final; per-view state lives in a `WeakHashMap`
   in the manager, because React Native stores the testID in `view.tag`).
   The C++ component descriptor comes from app codegen through the existing `OnLoad.cpp`
   `REACT_NATIVE_APP_COMPONENT_REGISTRATION` hook.

5. **OSC 633;D (KTD23).** The reader runs `CommandEndScanner` over raw bytes. Once a view is
   attached, `out` (the buffer JS polls with `read()`) only receives the markers, so the JS pump,
   `feedScreen` and `commandEndSync` keep driving mirror sync with no new events, and exit
   detection (`waitFor` + an empty `read`) is unchanged. The emulator itself ignores the unknown
   OSC.

6. **Resize.** TerminalView computes cols and rows from its font metrics and resizes the PTY
   through the bridge. `onPanelMetrics` is a no-op in native mode, so the JS estimate (8x16 px
   cells) cannot fight it.

7. **Input.** Tap focuses the view and shows the soft keyboard (`InputMethodManager.showSoftInput`).
   TerminalView's own `InputConnection` turns IME text and hardware keys into PTY bytes. The
   ExtraKeys row shows whenever the native terminal is on screen with the keyboard up. Its keys
   write bytes directly through `NativeBRCorePty.write`. Sticky Ctrl is the `ctrlArmed` prop:
   `TerminalViewClient.readControlKey()` applies it to the next typed key and fires `onCtrlUsed`,
   and JS disarms the key.

8. **Fallback.** The native renderer is the default. `"brcode.terminal.renderer": "line"` keeps the
   line-mode renderer as an escape hatch until its code is deleted.

9. **Keyboard.** Prop `editable` (false while the panel is closed, as on the line-mode TextInput)
   clears focus and hides the soft keyboard, so opening the sidebar does not leave it up.

10. **Theme.** `TermBridge` loads the VS Code Dark Modern terminal palette (fg `#cccccc`, bg
   `#1e1e1e`, the 16 ANSI colors) into Termux's global color scheme before any emulator exists.

11. **Test hook.** Debug builds set the view's `contentDescription` to the last 16k characters of
   the transcript (debounced 150 ms), so device smoke reads the terminal through `uiautomator
   dump` (resource-id `term-native`) and types with `adb shell input text` into the focused view.

12. **Licenses.** Apache-2.0: the NOTICE.txt entry names both libraries, the version, upstream URL
   and license. No upstream NOTICE file exists in those modules. The full Apache-2.0 text should
   ship with the in-app licenses screen when that exists. That is the same open item as the
   existing pty.cpp entry.

## Status (2026-10-19, device verified)

Verified on the API 34 emulator (receipts in `docs/receipts/2026-10-19/t1-*.png`, full
`scripts/device-smoke.sh` PASS with the native renderer as default): native prompt, no line-mode
input row, no crash or `Can't create handler`; tap + type; `stty size` follows panel drags and the
keyboard (9x54, 10x54, 27x54); `vi` with Esc from ExtraKeys and `:wq`; `top`; `seq 1 300 | more`;
sticky Ctrl + `r` starts mksh I-search and un-highlights Ctrl; fling scrollback over `seq 1 3000`;
long-press selection with Copy and Paste; `touch` shows in the explorer through the OSC 633;D
sync; Problems tab and back keeps scrollback; `exit` shows `[exit 0]` and Restart; `rg` and `jq`;
`"line"` still gives the old renderer.

Fixed on device: `view.tag` held the testID, not the client (ClassCastException on mount); the
keyboard stayed up over the sidebar after the panel closed.

Remaining:
- Pinch zoom is not exercised: `adb shell input` cannot inject a two-finger gesture. Font size is
  not persisted to settings.
- No `less` on the device image (toybox ships `more`); bundle one with the other CLI tools if
  wanted.
- The first key typed right after the very first tap can be lost while the IME binds (smoke waits
  3 s after focusing).
- The cursor is still drawn after `[exit N]`; no cursor blink.
- Delete the line-mode screen code (`feedScreen` and friends, the TextInput row).
