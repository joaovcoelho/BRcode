/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.ParcelFileDescriptor
import android.system.Os
import android.system.OsConstants
import com.brcode.specs.NativeBRCorePtySpec
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.nio.charset.StandardCharsets
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/** JNI in jni/pty.cpp, linked into appmodules (KTD5). */
object Pty {
  init {
    System.loadLibrary("appmodules")
  }

  /** Returns the PTY master fd; pid[0] receives the child pid. */
  @JvmStatic
  external fun spawn(
    cmd: String,
    cwd: String,
    argv: Array<String>,
    env: Array<String>,
    pid: IntArray,
    rows: Int,
    cols: Int,
  ): Int

  @JvmStatic external fun resize(fd: Int, rows: Int, cols: Int)

  /** Blocks until exit: status, or 128 + signal. */
  @JvmStatic external fun waitFor(pid: Int): Int
}

class NativeBRCorePtyModule(reactContext: ReactApplicationContext) :
  NativeBRCorePtySpec(reactContext) {

  private val sessions = ConcurrentHashMap<String, Session>()

  override fun spawn(
    cwd: String,
    cols: Double,
    rows: Double,
    env: ReadableMap,
    shell: String,
    promise: Promise,
  ) {
    val dir = resolveCwd(cwd)
    if (dir == null) {
      promise.reject("FOREIGN", "outside posixRoot")
      return
    }
    askNotificationsOnce()
    Thread {
      try {
        prepareExecDirs(reactApplicationContext)
        val sh = shell.ifBlank { DEFAULT_SHELL }
        val pid = IntArray(1)
        val envp = mergeEnv(
          System.getenv() + gitEnv(reactApplicationContext.filesDir) + nodeEnv(System.getenv("NODE_OPTIONS")),
          env.toHashMap(),
        )
        // argv[0] "-sh"-style login is not needed: mksh reads $ENV for interactive shells.
        val fd = Pty.spawn(sh, dir.path, arrayOf(sh), envp, pid, rows.toInt(), cols.toInt())
        val id = UUID.randomUUID().toString()
        val session = Session(fd, pid[0])
        sessions[id] = session
        val tag = "pty:$id"
        // Acquire before start so a shell that exits at once cannot release before it acquires.
        try {
          SessionService.acquire(reactApplicationContext, tag)
        } catch (err: Exception) {
          // The shell is already running: keep it, just without background protection.
          android.util.Log.w("BRCorePty", "foreground service refused: ${err.message}")
        }
        session.start { SessionService.release(reactApplicationContext, tag) }
        promise.resolve(id)
      } catch (err: Throwable) {
        promise.reject("SPAWN_FAILED", err.message, err)
      }
    }.start()
  }

  override fun write(sessionId: String, bytes: String, promise: Promise) {
    val session = sessions[sessionId]
    if (session == null) {
      promise.reject("DEAD", "no session")
      return
    }
    try {
      session.output.write(bytes.toByteArray(StandardCharsets.UTF_8))
      session.output.flush()
      promise.resolve(null)
    } catch (err: Exception) {
      promise.reject("WRITE_FAILED", err.message, err)
    }
  }

  override fun resize(sessionId: String, cols: Double, rows: Double, promise: Promise) {
    val session = sessions[sessionId]
    if (session == null) {
      promise.reject("DEAD", "no session")
      return
    }
    if (session.exitCode == null) {
      Pty.resize(session.pfd.fd, rows.toInt(), cols.toInt())
    }
    promise.resolve(null)
  }

  override fun kill(sessionId: String, promise: Promise) {
    val session = sessions.remove(sessionId)
    if (session == null) {
      promise.reject("DEAD", "no session")
      return
    }
    session.hangup()
    promise.resolve(null)
  }

  override fun read(sessionId: String, promise: Promise) {
    val session = sessions[sessionId]
    if (session == null) {
      promise.reject("DEAD", "no session")
      return
    }
    promise.resolve(session.drain())
  }

  override fun waitFor(sessionId: String, promise: Promise) {
    val session = sessions[sessionId]
    if (session == null) {
      promise.reject("DEAD", "no session")
      return
    }
    session.onExit { code -> promise.resolve(code.toDouble()) }
  }

  override fun invalidate() {
    for (session in sessions.values) {
      session.hangup()
    }
    sessions.clear()
    super.invalidate()
  }

  /** API 33+: ask once per process before the first session; the service runs either way. */
  private fun askNotificationsOnce() {
    if (Build.VERSION.SDK_INT < 33 || asked) {
      return
    }
    asked = true
    val activity = reactApplicationContext.currentActivity ?: return
    if (activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) !=
      PackageManager.PERMISSION_GRANTED
    ) {
      activity.runOnUiThread {
        activity.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 0)
      }
    }
  }

  private fun resolveCwd(cwd: String): File? {
    val path =
      when {
        cwd.startsWith("file://") -> cwd.removePrefix("file://")
        cwd.startsWith("/") -> cwd
        else -> return null
      }
    val root = reactApplicationContext.filesDir?.canonicalFile ?: return null
    val file = File(path).canonicalFile
    if (file != root && !file.path.startsWith("${root.path}/")) {
      return null
    }
    return file
  }

  private class Session(fd: Int, val pid: Int) {
    val pfd: ParcelFileDescriptor = ParcelFileDescriptor.adoptFd(fd)
    val output = FileOutputStream(pfd.fileDescriptor)
    private val lock = Object()
    private val out = StringBuilder()
    private val exitListeners = mutableListOf<(Int) -> Unit>()
    @Volatile var exitCode: Int? = null

    fun start(onDone: () -> Unit) {
      val reader =
        Thread {
          val input = FileInputStream(pfd.fileDescriptor)
          val buf = ByteArray(4096)
          val utf8 = Utf8Stream()
          try {
            while (true) {
              val n = input.read(buf)
              if (n < 0) {
                break
              }
              val text = utf8.decode(buf, n)
              synchronized(lock) { out.append(text) }
            }
          } catch (_: Exception) {
            // EIO once the last slave fd closes.
          }
          val tail = utf8.finish()
          synchronized(lock) { out.append(tail) }
        }
      reader.start()
      Thread {
        val code = Pty.waitFor(pid)
        // Let the reader drain the final output; a background child holding the slave open must not block exit.
        reader.join(500)
        val listeners =
          synchronized(lock) {
            exitCode = code
            exitListeners.toList().also { exitListeners.clear() }
          }
        listeners.forEach { it(code) }
        onDone()
      }.start()
    }

    fun onExit(fn: (Int) -> Unit) {
      val code =
        synchronized(lock) {
          exitCode ?: run {
            exitListeners.add(fn)
            return
          }
        }
      fn(code)
    }

    fun hangup() {
      if (exitCode == null) {
        try {
          Os.kill(pid, OsConstants.SIGHUP)
        } catch (_: Exception) {
        }
      }
      try {
        pfd.close()
      } catch (_: Exception) {
      }
    }

    fun drain(): String {
      synchronized(lock) {
        val text = out.toString()
        out.setLength(0)
        return text
      }
    }
  }

  companion object {
    const val NAME = NativeBRCorePtySpec.NAME
    private const val DEFAULT_SHELL = "/system/bin/sh"
    @Volatile private var asked = false
  }
}
