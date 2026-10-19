/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.termux.terminal

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.util.Log
import com.termux.view.TerminalView
import java.io.IOException
import java.io.OutputStream
import java.nio.charset.StandardCharsets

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
  @Volatile var view: TerminalView? = null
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
    view?.onScreenUpdated()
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
    view?.invalidate()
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
    const val TRANSCRIPT_ROWS = 5000
    // Any `what` but MSG_PROCESS_EXITED (4) makes MainThreadHandler drain the queue.
    private const val NEW_INPUT = 1
  }
}
