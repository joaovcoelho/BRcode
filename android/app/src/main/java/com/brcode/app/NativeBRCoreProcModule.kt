/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.content.Context
import android.system.Os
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
        val bundled = File(binDir, name)
        if (!name.contains('/') && bundled.exists()) {
          promise.resolve(bundled.absolutePath)
          return@Thread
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
          withExecEnv(ProcessBuilder(argv))
            .directory(java.io.File(cwd))
            .start()
        proc.outputStream.close()
        // Drain both pipes while waiting: a child that fills a 64 KB pipe buffer
        // would otherwise block forever and hit the timeout (e.g. git status on a big tree).
        var out = ""
        var errText = ""
        val outReader = Thread { out = proc.inputStream.bufferedReader().readText() }.apply { start() }
        val errReader = Thread { errText = proc.errorStream.bufferedReader().readText() }.apply { start() }
        val done = proc.waitFor(8, TimeUnit.SECONDS)
        if (!done) {
          proc.destroyForcibly()
          promise.reject("TIMEOUT", "command timed out")
          return@Thread
        }
        outReader.join()
        errReader.join()
        val row = Arguments.createMap()
        row.putString("stdout", out)
        row.putString("stderr", errText)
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
        val proc = withExecEnv(ProcessBuilder(argv)).directory(dir).redirectErrorStream(true).start()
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

  /**
   * filesDir/bin: fixed names for executables shipped as jniLibs (`node` -> nativeLibraryDir/libnode.so)
   * plus the JS assets Node runs (sibling of `node`, see extHost.ts and extensions.ts).
   * SELinux checks the symlink target, so exec through it is allowed. Rebuilt per install.
   */
  private val binDir: File by lazy { prepareBin() }

  private fun prepareBin(): File {
    val ctx = reactApplicationContext
    val libDir = ctx.applicationInfo.nativeLibraryDir
    val bin = File(ctx.filesDir, "bin")
    @Suppress("DEPRECATION")
    val installed = ctx.packageManager.getPackageInfo(ctx.packageName, 0).lastUpdateTime
    val stamp = execStamp(libDir, installed)
    val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    if (!farmStale(prefs.getString(STAMP_KEY, null), stamp)) {
      return bin
    }
    bin.deleteRecursively()
    // Pre-jniLibs Node copy: SELinux refuses to exec it (execute_no_trans) and it is ~118 MB.
    File(ctx.filesDir, "node").deleteRecursively()
    bin.mkdirs()
    for (name in EXECUTABLES) {
      val lib = File(libDir, "lib$name.so")
      if (lib.exists()) {
        Os.symlink(lib.path, File(bin, name).path)
      }
    }
    for (asset in SCRIPTS) {
      try {
        ctx.assets.open(asset).use { input -> File(bin, asset).outputStream().use { input.copyTo(it) } }
      } catch (_: Exception) {
      }
    }
    prefs.edit().putString(STAMP_KEY, stamp).commit()
    return bin
  }

  private fun withExecEnv(builder: ProcessBuilder): ProcessBuilder {
    val env = builder.environment()
    val libDir = reactApplicationContext.applicationInfo.nativeLibraryDir
    env["LD_LIBRARY_PATH"] = listOfNotNull(libDir, env["LD_LIBRARY_PATH"]).joinToString(":")
    env["PATH"] = "${File(reactApplicationContext.filesDir, "bin").path}:${env["PATH"] ?: "/system/bin"}"
    return builder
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
        } finally {
          val tail = utf8.finish()
          synchronized(lock) { out.append(tail) }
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
    private const val PREFS = "brcode.exec"
    private const val STAMP_KEY = "binStamp"
    // jniLibs/<abi>/lib<name>.so, linked as filesDir/bin/<name> when packaged.
    private val EXECUTABLES = listOf("node", "git")
    private val SCRIPTS = listOf("eh-bootstrap.js", "vsix-unpack.js")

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
