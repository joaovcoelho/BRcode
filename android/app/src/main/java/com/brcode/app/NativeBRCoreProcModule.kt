/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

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

/** Never throws: reader threads can outlive React (reload, teardown). */
internal fun ReactApplicationContext.emitIfActive(event: String, data: Any?) {
  runCatching { if (hasActiveReactInstance()) emitDeviceEvent(event, data) }
}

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

  override fun execFile(file: String, args: ReadableArray, cwd: String, timeoutMs: Double, promise: Promise) {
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
        // A killed child closes the pipes under the readers; an uncaught throw there kills the app.
        val outReader = Thread { out = runCatching { proc.inputStream.bufferedReader().readText() }.getOrDefault("") }.apply { start() }
        val errReader = Thread { errText = runCatching { proc.errorStream.bufferedReader().readText() }.getOrDefault("") }.apply { start() }
        val limit = timeoutMs.toLong().takeIf { it > 0 } ?: 8000L
        val done = proc.waitFor(limit, TimeUnit.MILLISECONDS)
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
        // KTD24: a spawned child (the extension host sidecar) keeps SessionService up while it lives.
        val tag = "proc:$id"
        try {
          SessionService.acquire(reactApplicationContext, tag)
        } catch (err: Exception) {
          android.util.Log.w("BRCoreProc", "foreground service refused: ${err.message}")
        }
        session.startReader({ reactApplicationContext.emitIfActive("brcodeOutput", id) }) {
          SessionService.release(reactApplicationContext, tag)
        }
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

  override fun prepareEh(promise: Promise) {
    Thread {
      try {
        prepareExecDirs(reactApplicationContext)
        promise.resolve(extractEh(reactApplicationContext)?.path ?: "")
      } catch (err: Exception) {
        promise.reject("MISSING", err.message, err)
      }
    }.start()
  }

  override fun invalidate() {
    for (session in sessions.values) {
      session.process.destroyForcibly()
    }
    sessions.clear()
    super.invalidate()
  }

  private val binDir: File by lazy { prepareExecDirs(reactApplicationContext) }

  private fun withExecEnv(builder: ProcessBuilder): ProcessBuilder {
    val env = builder.environment()
    val libDir = reactApplicationContext.applicationInfo.nativeLibraryDir
    env["LD_LIBRARY_PATH"] = listOfNotNull(libDir, env["LD_LIBRARY_PATH"]).joinToString(":")
    // binDir runs prepareExecDirs, which ships brcode-node-preload.cjs, before nodePreload looks for it.
    // home/.local/bin: npm -g and pip --user programs. alpine: programs apk installs (full flavor).
    val files = reactApplicationContext.filesDir.path
    val userBins = listOf("home/.local/bin", "alpine/usr/bin", "alpine/usr/sbin", "alpine/bin", "alpine/sbin").joinToString(":") { "$files/$it" }
    env["PATH"] = "${binDir.path}:$userBins:${env["PATH"] ?: "/system/bin"}"
    env["PYTHONHOME"] = File(reactApplicationContext.filesDir, "python").path
    env["SSL_CERT_FILE"] = File(reactApplicationContext.filesDir, CA_BUNDLE).path
    // os.tmpdir() falls back to /tmp, which Android does not have.
    env["TMPDIR"] = reactApplicationContext.cacheDir.path
    env.putAll(gitEnv(reactApplicationContext.filesDir))
    env.putAll(toolEnv(reactApplicationContext.filesDir, BUILD_FLAVOR))
    env.putAll(nodeEnv(env["NODE_OPTIONS"], nodePreload(reactApplicationContext.filesDir)))
    env.putAll(FlavorSupport.execEnv(reactApplicationContext))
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

    /** [onOutput]: unread text appeared where there was none, and once at the end. */
    fun startReader(onOutput: () -> Unit, onEnd: () -> Unit) {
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
            val first = synchronized(lock) { (out.isEmpty() && text.isNotEmpty()).also { out.append(text) } }
            if (first) onOutput()
          }
        } catch (_: Exception) {
        } finally {
          val tail = utf8.finish()
          synchronized(lock) { out.append(tail) }
          dead = true
          onOutput()
          onEnd()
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
