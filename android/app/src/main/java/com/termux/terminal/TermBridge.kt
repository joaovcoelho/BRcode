/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.termux.terminal

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.termux.view.TerminalView
import java.io.IOException
import java.io.OutputStream
import java.nio.charset.StandardCharsets
import java.util.Properties

/**
 * A Termux TerminalSession driven by a PTY BRcode already owns (NativeBRCorePtyModule).
 *
 * Lives in com.termux.terminal for TerminalSession's package-private queues and fields. Setting
 * mEmulator up front means updateSize() never reaches initializeEmulator(), which would fork a
 * second shell. Must be built on the main thread (TerminalSession creates a main-thread Handler).
 * ponytail: tied to terminal-emulator v0.118.3 internals; a version bump must re-read
 * TerminalSession.java (fields mEmulator, mShellPid, mTerminalFileDescriptor, the two queues).
 */
class TermBridge(
  context: Context,
  fd: Int,
  pid: Int,
  cols: Int,
  rows: Int,
  private val sink: OutputStream,
) : TerminalSessionClient {
  private val app = context.applicationContext
  /** Main thread. React Native can drop an unused view long after its successor attached, so one slot is not enough. */
  val views = mutableSetOf<TerminalView>()
  val session = TerminalSession("", "", arrayOf(), arrayOf(), TRANSCRIPT_ROWS, this)

  init {
    session.mEmulator = TerminalEmulator(session, cols, rows, 0, 0, TRANSCRIPT_ROWS, this)
    session.mShellPid = pid
    setFd(fd)
    // Keystrokes from TerminalView land in mTerminalToProcessIOQueue; drain them into the PTY.
    Thread({
      val buf = ByteArray(4096)
      try {
        while (true) {
          val n = session.mTerminalToProcessIOQueue.read(buf, true)
          if (n < 0) {
            break
          }
          sink.write(buf, 0, n)
          sink.flush()
        }
      } catch (_: IOException) {
        // PTY closed.
      }
    }, "BRTermWriter[$pid]").start()
  }

  /** Main thread only: replays output that arrived before the view attached. */
  fun appendNow(bytes: ByteArray) {
    if (bytes.isNotEmpty()) {
      session.mEmulator.append(bytes, bytes.size)
    }
  }

  /** PTY reader thread. Blocks while the 4 KiB queue is full, which back-pressures the shell. */
  fun feed(bytes: ByteArray, n: Int) {
    if (session.mProcessToTerminalIOQueue.write(bytes, 0, n)) {
      session.mMainThreadHandler.sendEmptyMessage(NEW_INPUT)
    }
  }

  /** Waiter thread, after the reader drained. Not cleanupResources(): that would close our fd. */
  fun exited(code: Int) {
    val note = "\r\n[exit $code]\r\n".toByteArray(StandardCharsets.UTF_8)
    feed(note, note.size)
    synchronized(session) {
      session.mShellPid = -1
      session.mShellExitStatus = code
    }
    session.mTerminalToProcessIOQueue.close()
    // The module closes the fd on kill; resizes after that must not ioctl a reused number.
    setFd(-1)
  }

  private fun setFd(fd: Int) {
    TerminalSession::class.java.getDeclaredField("mTerminalFileDescriptor").apply {
      isAccessible = true
      setInt(session, fd)
    }
  }

  override fun onTextChanged(changedSession: TerminalSession) {
    views.forEach { it.onScreenUpdated() }
    if (describeScreen) {
      main.removeCallbacks(describeNow)
      main.postDelayed(describeNow, DESCRIBE_DELAY_MS)
    }
  }

  /**
   * Debug builds: the transcript tail becomes the view's contentDescription so device smoke can
   * read the terminal through `uiautomator dump`. Debounced, so a burst of output costs one copy.
   */
  var describeScreen = false
  private val main = Handler(Looper.getMainLooper())
  val describeNow = Runnable {
    val text = session.mEmulator?.screen?.transcriptText?.takeLast(DESCRIBE_CHARS)
    views.forEach { it.contentDescription = text }
  }

  // The emulator copied the global scheme when it was built above.
  private var shown = scheme

  /** Main thread. Resets this session's colours only when the theme changed, so OSC colour changes survive a re-attach. */
  fun usePalette(palette: List<String>) {
    setScheme(palette)
    if (palette != shown) {
      shown = palette
      session.mEmulator.mColors.reset()
      views.forEach { it.invalidate() }
    }
  }

  override fun onTitleChanged(changedSession: TerminalSession) {}

  override fun onSessionFinished(finishedSession: TerminalSession) {}

  override fun onCopyTextToClipboard(session: TerminalSession, text: String) {
    app.getSystemService(ClipboardManager::class.java)
      ?.setPrimaryClip(ClipData.newPlainText("terminal", text))
  }

  override fun onPasteTextFromClipboard(session: TerminalSession) {
    val clip = app.getSystemService(ClipboardManager::class.java)?.primaryClip ?: return
    val text = clip.getItemAt(0)?.coerceToText(app)?.toString() ?: return
    session.mEmulator?.paste(text)
  }

  override fun onBell(session: TerminalSession) {}

  override fun onColorsChanged(session: TerminalSession) {
    views.forEach { it.invalidate() }
  }

  override fun onTerminalCursorStateChange(state: Boolean) {}

  override fun getTerminalCursorStyle(): Int? = null

  override fun logError(tag: String, message: String) {
    Log.e(tag, message)
  }

  override fun logWarn(tag: String, message: String) {
    Log.w(tag, message)
  }

  override fun logInfo(tag: String, message: String) {}

  override fun logDebug(tag: String, message: String) {}

  override fun logVerbose(tag: String, message: String) {}

  override fun logStackTraceWithMessage(tag: String, message: String, e: Exception) {
    Log.e(tag, message, e)
  }

  override fun logStackTrace(tag: String, e: Exception) {
    Log.e(tag, "", e)
  }

  companion object {
    /** Foreground, background, cursor and the 16 ANSI colours. */
    const val PALETTE_SIZE = 19
    private var scheme: List<String>? = null

    /** Main thread. The scheme is global to the library and read when an emulator resets its colours. */
    private fun setScheme(palette: List<String>) {
      if (palette == scheme) {
        return
      }
      scheme = palette
      TerminalColors.COLOR_SCHEME.updateWith(
        Properties().apply {
          put("foreground", palette[0])
          put("background", palette[1])
          put("cursor", palette[2])
          palette.drop(3).forEachIndexed { i, colour -> put("color$i", colour) }
        },
      )
    }

    const val TRANSCRIPT_ROWS = 5000
    private const val DESCRIBE_DELAY_MS = 150L
    private const val DESCRIBE_CHARS = 16_000
    // Any `what` but MSG_PROCESS_EXITED (4) makes MainThreadHandler drain the queue.
    private const val NEW_INPUT = 1
  }
}
