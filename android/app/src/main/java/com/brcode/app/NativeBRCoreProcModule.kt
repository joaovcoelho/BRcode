/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.os.Build
import com.brcode.specs.NativeBRCoreProcSpec
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableArray
import java.io.File
import java.nio.charset.StandardCharsets
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

class NativeBRCoreProcModule(reactContext: ReactApplicationContext) :
  NativeBRCoreProcSpec(reactContext) {

  private val sessions = ConcurrentHashMap<String, Session>()

  override fun which(name: String, promise: Promise) {
    if (name.isBlank()) {
      promise.reject("EMPTY", "empty name")
      return
    }
    Thread {
      try {
        if (name == "node") {
          val bundled = extractNode()
          if (bundled != null) {
            promise.resolve(bundled.absolutePath)
            return@Thread
          }
        }
        val proc =
          ProcessBuilder("sh", "-c", "command -v ${shellQuote(name)}")
            .directory(reactApplicationContext.filesDir)
            .start()
        val done = proc.waitFor(8, TimeUnit.SECONDS)
        if (!done) {
          proc.destroyForcibly()
          promise.reject("TIMEOUT", "command timed out")
          return@Thread
        }
        val path = proc.inputStream.bufferedReader().readText().trim()
        if (path.isEmpty() || proc.exitValue() != 0) {
          promise.reject("NOT_FOUND", "not found")
          return@Thread
        }
        promise.resolve(path)
      } catch (err: Exception) {
        promise.reject("WHICH_FAILED", err.message, err)
      }
    }.start()
  }

  override fun execFile(file: String, args: ReadableArray, cwd: String, promise: Promise) {
    if (file.isBlank()) {
      promise.reject("EMPTY", "empty file")
      return
    }
    Thread {
      try {
        val argv = mutableListOf(file)
        for (i in 0 until args.size()) {
          argv.add(args.getString(i) ?: "")
        }
        val proc =
          ProcessBuilder(argv)
            .directory(java.io.File(cwd))
            .start()
        val done = proc.waitFor(8, TimeUnit.SECONDS)
        if (!done) {
          proc.destroyForcibly()
          promise.reject("TIMEOUT", "command timed out")
          return@Thread
        }
        val row = Arguments.createMap()
        row.putString("stdout", proc.inputStream.bufferedReader().readText())
        row.putString("stderr", proc.errorStream.bufferedReader().readText())
        row.putInt("exitCode", proc.exitValue())
        promise.resolve(row)
      } catch (err: Exception) {
        promise.reject("EXEC_FAILED", err.message, err)
      }
    }.start()
  }

  override fun spawn(file: String, args: ReadableArray, cwd: String, promise: Promise) {
    if (file.isBlank()) {
      promise.reject("EMPTY", "empty file")
      return
    }
    val dir = resolveCwd(cwd)
    if (dir == null) {
      promise.reject("FOREIGN", "outside posixRoot")
      return
    }
    Thread {
      try {
        val argv = mutableListOf(file)
        for (i in 0 until args.size()) {
          argv.add(args.getString(i) ?: "")
        }
        val proc = ProcessBuilder(argv).directory(dir).redirectErrorStream(true).start()
        val id = UUID.randomUUID().toString()
        val session = Session(proc)
        sessions[id] = session
        session.startReader()
        val row = Arguments.createMap()
        row.putString("id", id)
        row.putInt("pid", pidOf(proc))
        promise.resolve(row)
      } catch (err: Exception) {
        promise.reject("SPAWN_FAILED", err.message, err)
      }
    }.start()
  }

  override fun write(id: String, data: String, promise: Promise) {
    val session = sessions[id]
    if (session == null) {
      promise.reject("DEAD", "no session")
      return
    }
    try {
      session.process.outputStream.write(data.toByteArray(StandardCharsets.UTF_8))
      session.process.outputStream.flush()
      promise.resolve(null)
    } catch (err: Exception) {
      promise.reject("WRITE_FAILED", err.message, err)
    }
  }

  override fun read(id: String, promise: Promise) {
    val session = sessions[id]
    if (session == null) {
      promise.reject("DEAD", "no session")
      return
    }
    if (session.dead && session.pending.isEmpty()) {
      sessions.remove(id)
      promise.reject("DEAD", "exited")
      return
    }
    promise.resolve(session.drain())
  }

  override fun kill(id: String, promise: Promise) {
    val session = sessions.remove(id)
    if (session == null) {
      promise.reject("DEAD", "no session")
      return
    }
    session.process.destroyForcibly()
    promise.resolve(null)
  }

  override fun invalidate() {
    for (session in sessions.values) {
      session.process.destroyForcibly()
    }
    sessions.clear()
    super.invalidate()
  }

  private fun extractNode(): File? {
    val dest = File(reactApplicationContext.filesDir, "node/node")
    if (dest.exists() && dest.canExecute()) {
      extractBootstrap()
      return dest
    }
    for (abi in Build.SUPPORTED_ABIS) {
      try {
        reactApplicationContext.assets.open("node/$abi/node").use { input ->
          dest.parentFile?.mkdirs()
          dest.outputStream().use { input.copyTo(it) }
        }
        dest.setReadable(true, false)
        dest.setExecutable(true, false)
        extractBootstrap()
        extractUnpack()
        return dest
      } catch (_: Exception) {
      }
    }
    return null
  }

  private fun extractBootstrap() {
    extractAsset("eh-bootstrap.js")
  }

  private fun extractUnpack() {
    extractAsset("vsix-unpack.js")
  }

  private fun extractAsset(name: String) {
    val dest = File(reactApplicationContext.filesDir, "node/$name")
    if (dest.exists()) {
      return
    }
    try {
      reactApplicationContext.assets.open(name).use { input ->
        dest.parentFile?.mkdirs()
        dest.outputStream().use { input.copyTo(it) }
      }
    } catch (_: Exception) {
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
    if (file != root && !file.path.startsWith("${root.path}${File.separator}")) {
      return null
    }
    return file
  }

  private class Session(val process: Process) {
    private val lock = Any()
    private val out = StringBuilder()
    @Volatile var dead = false

    val pending: String
      get() = synchronized(lock) { out.toString() }

    fun startReader() {
      Thread {
        val buf = ByteArray(4096)
        try {
          while (true) {
            val n = process.inputStream.read(buf)
            if (n < 0) {
              break
            }
            synchronized(lock) { out.append(String(buf, 0, n, StandardCharsets.UTF_8)) }
          }
        } catch (_: Exception) {
        } finally {
          dead = true
        }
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
    const val NAME = NativeBRCoreProcSpec.NAME

    private fun shellQuote(text: String): String =
      "'" + text.replace("'", "'\\''") + "'"

    private fun pidOf(proc: Process): Int {
      try {
        val method = proc.javaClass.methods.firstOrNull { it.name == "pid" && it.parameterCount == 0 }
        if (method != null) {
          return when (val value = method.invoke(proc)) {
            is Int -> value
            is Long -> value.toInt()
            else -> 0
          }
        }
      } catch (_: Exception) {
      }
      return 0
    }
  }
}
