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
   and uses Termux's `TerminalView` directly (it is final; per-view state hangs off `view.tag`).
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

8. **Fallback.** Setting `"brcode.terminal.renderer": "native"` turns the new renderer on. Any
   other value or no value keeps the line-mode renderer. The default flips once there is an
   emulator receipt.

9. **Licenses.** Apache-2.0: the NOTICE.txt entry names both libraries, the version, upstream URL
   and license. No upstream NOTICE file exists in those modules. The full Apache-2.0 text should
   ship with the in-app licenses screen when that exists. That is the same open item as the
   existing pty.cpp entry.

## Status (end of session 2026-10-19)

Done: dependency, `TermBridge`, view manager + codegen spec, PTY module wiring (attach, replay,
marker passthrough, exit), JS setting + native branch in `TerminalView`/`PanelHost`/`EditorShell`,
NOTICE entry, Kotlin tests (`TerminalEmulatorTest`: cursor addressing, alt screen, DSR reply, OSC
marker invisible, scanner across splits) and a Jest test (`TerminalView.test.tsx`).

Not verified: anything on device. `assembleDebug` (the C++ codegen part) was not built this
session.

Remaining:
- Colors and theme (TerminalEmulator defaults to its own palette; map to `#1e1e1e` tokens), font
  size persisted to settings, a cursor blink rate.
- Text selection uses Termux's floating action mode. Check that it works inside the RN Activity.
- Flip the default to native, then delete the line-mode screen code (`feedScreen` and friends,
  the TextInput row) once it has an emulator receipt.

## Device verification (next session)

1. `cd android && ./gradlew :app:assembleDebug` (first build downloads the JitPack AARs; it also
   compiles the new codegen C++ component). Install, `adb reverse tcp:8081 tcp:8081`, start Metro.
2. Open a workspace. In user settings add `"brcode.terminal.renderer": "native"`, reload.
3. Open the Terminal panel. Expect the prompt rendered by the native view (no TextInput row).
   `adb logcat | grep -E "ReactNativeJS|BRCorePty|TerminalSession|avc"` must show no crash or
   `Can't create handler` errors.
4. Tap the terminal. The soft keyboard opens; type `ls`, Enter. Then `echo $COLUMNS $LINES` /
   `stty size` matches the panel. Drag the panel height, re-run `stty size`, and the value
   changes.
5. `vi /tmp/x` (or `busybox vi`), insert text, Esc from ExtraKeys, `:wq`. Run `top`, quit with
   `q`. Run `less` on a long file. All three should draw full-screen and restore the prompt.
6. ExtraKeys Ctrl, then `r` on the soft keyboard, starts reverse search (^R) and the Ctrl key
   un-highlights.
7. Pinch to zoom changes the font, and cols/rows follow. Fling scrolls back through `seq 1 3000`.
   Long-press selects text and Copy works.
8. In the workspace, `touch newfile` then check that the explorer shows it about 1 s later. That
   proves OSC 633;D still reaches `commandEndSync` → `syncPosix`.
9. Switch to Problems and back. Scrollback is intact. Type `exit`. `[exit 0]` shows and Restart
   appears.
10. Remove the setting and reload. The line-mode terminal works as before.
