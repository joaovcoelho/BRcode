/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import com.brcode.specs.NativeBRCorePtySpec
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import java.io.File
import java.nio.charset.StandardCharsets
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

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
    Thread {
      try {
        val sh = shell.ifBlank { DEFAULT_SHELL }
        // ponytail: pipes not full termios; upgrade to ptmx/JNI if apps need job control
        val builder =
          ProcessBuilder(sh)
            .directory(dir)
            .redirectErrorStream(true)
        val exports = applyEnv(builder, env)
        val proc = builder.start()
        val id = UUID.randomUUID().toString()
        val session = Session(proc, cols.toInt(), rows.toInt())
        sessions[id] = session
        session.startReader()
        if (exports.isNotEmpty()) {
          proc.outputStream.write(exports.toByteArray(StandardCharsets.UTF_8))
          proc.outputStream.flush()
        }
        promise.resolve(id)
      } catch (err: Exception) {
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
      session.process.outputStream.write(bytes.toByteArray(StandardCharsets.UTF_8))
      session.process.outputStream.flush()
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
    session.cols = cols.toInt()
    session.rows = rows.toInt()
    promise.resolve(null)
  }

  override fun kill(sessionId: String, promise: Promise) {
    val session = sessions.remove(sessionId)
    if (session == null) {
      promise.reject("DEAD", "no session")
      return
    }
    session.process.destroyForcibly()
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

  override fun invalidate() {
    for (session in sessions.values) {
      session.process.destroyForcibly()
    }
    sessions.clear()
    super.invalidate()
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

  private fun applyEnv(builder: ProcessBuilder, env: ReadableMap): String {
    val environ = builder.environment()
    val exports = StringBuilder()
    for ((rawKey, rawVal) in env.toHashMap()) {
      val key = rawKey as? String ?: continue
      if (!ENV_KEY.matches(key)) {
        continue
      }
      val value = rawVal?.toString() ?: ""
      environ[key] = value
      exports.append("export ").append(key).append('=').append(shellQuote(value)).append('\n')
    }
    return exports.toString()
  }

  private class Session(val process: Process, var cols: Int, var rows: Int) {
    private val lock = Any()
    private val out = StringBuilder()

    fun startReader() {
      Thread {
        val buf = ByteArray(4096)
        val utf8 = Utf8Stream()
        try {
          while (true) {
            val n = process.inputStream.read(buf)
            if (n < 0) {
              break
            }
            val text = utf8.decode(buf, n)
            synchronized(lock) { out.append(text) }
          }
        } catch (_: Exception) {
        }
        val tail = utf8.finish()
        synchronized(lock) { out.append(tail) }
      }.start()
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
    private val ENV_KEY = Regex("[A-Za-z_][A-Za-z0-9_]*")

    fun shellQuote(text: String): String = "'" + text.replace("'", "'\\''") + "'"
  }
}
