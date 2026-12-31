/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.content.Context
import android.os.ParcelFileDescriptor
import android.system.Os
import android.system.OsConstants
import com.brcode.specs.NativeBRCorePtySpec
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.termux.terminal.TermBridge
import java.io.ByteArrayOutputStream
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

  override fun spawn(
    cwd: String,
    cols: Double,
    rows: Double,
    env: ReadableMap,
    shell: String,
    args: ReadableArray,
    unsetEnv: ReadableArray,
    strictShell: Boolean,
    promise: Promise,
  ) {
    val dir = resolveCwd(cwd)
    if (dir == null) {
      promise.reject("FOREIGN", "outside posixRoot")
      return
    }
    Thread {
      try {
        prepareExecDirs(reactApplicationContext)
        // pty.cpp only prints a chdir failure, then runs the shell in the app's own directory.
        require(dir.isDirectory) { "cwd is not a directory: ${dir.path}" }
        val argv = ptyArgv(shell, args.toArrayList().map { it.toString() }, strictShell)
        val pid = IntArray(1)
        val envp = mergeEnv(
          System.getenv() + gitEnv(reactApplicationContext.filesDir) + toolEnv(reactApplicationContext.filesDir, BUILD_FLAVOR) + nodeEnv(System.getenv("NODE_OPTIONS"), nodePreload(reactApplicationContext.filesDir)) +
            FlavorSupport.execEnv(reactApplicationContext),
          env.toHashMap(),
          unsetEnv.toArrayList().map { it.toString() },
        )
        // bash reads HOME/.bashrc (which sources BRCODE_RC); mksh reads $ENV. No login shell needed.
        val fd = Pty.spawn(argv[0], dir.path, argv, envp, pid, rows.toInt(), cols.toInt())
        val id = UUID.randomUUID().toString()
        val session = Session(fd, pid[0], cols.toInt(), rows.toInt())
        sessions[id] = session
        val tag = "pty:$id"
        // Acquire before start so a shell that exits at once cannot release before it acquires.
        try {
          SessionService.acquire(reactApplicationContext, tag)
        } catch (err: Exception) {
          // The shell is already running: keep it, just without background protection.
          android.util.Log.w("BRCorePty", "foreground service refused: ${err.message}")
        }
        session.start({ reactApplicationContext.emitIfActive("brcodeOutput", id) }) {
          SessionService.release(reactApplicationContext, tag)
        }
        promise.resolve(
          Arguments.createMap().apply {
            putString("id", id)
            putInt("pid", pid[0])
          },
        )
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
      session.cols = cols.toInt()
      session.rows = rows.toInt()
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

  internal class Session(fd: Int, val pid: Int, @Volatile var cols: Int, @Volatile var rows: Int) {
    val pfd: ParcelFileDescriptor = ParcelFileDescriptor.adoptFd(fd)
    val output = FileOutputStream(pfd.fileDescriptor)
    private val lock = Object()
    private val out = StringBuilder()
    private val exitListeners = mutableListOf<(Int) -> Unit>()
    @Volatile var exitCode: Int? = null
    /** Set once a BRTerminalView renders this session; from then on output bypasses `out`. */
    private var terminal: TermBridge? = null
    /** Raw output until a view attaches; JS may already have drained `out` by then. */
    private val replay = ByteArrayOutputStream()

    /** Main thread. Everything the shell printed so far is replayed into the emulator first. */
    fun attach(context: Context): TermBridge =
      synchronized(lock) {
        terminal ?: TermBridge(context, pfd.fd, pid, cols, rows, output).also {
          it.appendNow(replay.toByteArray())
          replay.reset()
          exitCode?.let(it::exited)
          terminal = it
        }
      }

    private fun keepForReplay(buf: ByteArray, n: Int) {
      replay.write(buf, 0, n)
      // ponytail: keeps the last 128-256 KiB; a cut can land mid-escape, the emulator shrugs it off.
      if (replay.size() > REPLAY_CAP) {
        val all = replay.toByteArray()
        replay.reset()
        replay.write(all, all.size - REPLAY_CAP / 2, REPLAY_CAP / 2)
      }
    }

    /** [onOutput]: unread text appeared where there was none, and once after the exit code is set. */
    fun start(onOutput: () -> Unit, onDone: () -> Unit) {
      val reader =
        Thread {
          val input = FileInputStream(pfd.fileDescriptor)
          val buf = ByteArray(4096)
          val utf8 = Utf8Stream()
          val marks = CommandEndScanner()
          val links = BrowserLinkScanner()
          try {
            while (true) {
              val n = input.read(buf)
              if (n < 0) {
                break
              }
              val text = utf8.decode(buf, n)
              val hits = marks.scan(buf, n)
              val requests = links.scan(text)
              var first = false
              val term =
                synchronized(lock) {
                  val wasEmpty = out.isEmpty()
                  // JS still polls read(): it keeps getting the OSC 633;D markers (mirror sync) and the
                  // browser-open requests (the app asks the user, then opens them).
                  terminal?.also {
                    repeat(hits) { out.append(COMMAND_END) }
                    requests.forEach { out.append(BrowserLinkScanner.sequence(it)) }
                    outputSign(buf, marks.rest, n, out)?.let(out::append)
                  } ?: run {
                    out.append(text)
                    keepForReplay(buf, n)
                    null
                  }.also { first = wasEmpty && out.isNotEmpty() }
                }
              if (first) onOutput()
              term?.feed(buf, n)
            }
          } catch (_: Exception) {
            // EIO once the last slave fd closes.
          }
          val tail = utf8.finish()
          val first =
            synchronized(lock) {
              (terminal == null && out.isEmpty() && tail.isNotEmpty()).also { if (terminal == null) out.append(tail) }
            }
          if (first) onOutput()
        }
      reader.start()
      Thread {
        val code = Pty.waitFor(pid)
        // Let the reader drain the final output; a background child holding the slave open must not block exit.
        reader.join(500)
        val (listeners, term) =
          synchronized(lock) {
            exitCode = code
            exitListeners.toList().also { exitListeners.clear() } to terminal
          }
        term?.exited(code)
        listeners.forEach { it(code) }
        onOutput()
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
    // Process-wide so BRTerminalViewManager can find a session by id.
    internal val sessions = ConcurrentHashMap<String, Session>()
    private const val COMMAND_END = "\u001b]633;D\u0007"
    private const val REPLAY_CAP = 256 * 1024
  }
}

/** Counts OSC 633;D command-end markers (KTD23) in raw PTY bytes, across read boundaries. */
class CommandEndScanner {
  private var matched = 0
  private var endedByEsc = false

  /** Where the bytes after the last marker start in the chunk just scanned; 0 without a marker. */
  var rest = 0
    private set

  fun scan(buf: ByteArray, n: Int): Int {
    var hits = 0
    rest = 0
    for (i in 0 until n) {
      val b = buf[i]
      // The backslash of an ESC \ terminator belongs to the marker.
      if (endedByEsc && b == '\\'.code.toByte()) rest = i + 1
      endedByEsc = false
      matched =
        when {
          // Terminator: BEL, or ESC of ESC \.
          matched == PREFIX.size -> {
            if (b == BEL || b == ESC) {
              hits++
              rest = i + 1
              endedByEsc = b == ESC
            }
            if (b == ESC) 1 else 0
          }
          b == PREFIX[matched] -> matched + 1
          b == ESC -> 1
          else -> 0
        }
    }
    return hits
  }

  private companion object {
    val PREFIX = "\u001b]633;D".toByteArray(StandardCharsets.US_ASCII)
    const val ESC: Byte = 0x1b
    const val BEL: Byte = 0x07
  }
}

/**
 * With a view attached JavaScript gets no output, only this sign that a command printed: "\n" for a new line since
 * its last marker, else NUL for any byte. Null when [waiting] ends with it already, so it does not grow unread.
 */
fun outputSign(buf: ByteArray, from: Int, n: Int, waiting: CharSequence): String? {
  if (from >= n) return null
  val sign = if ((from until n).any { buf[it] == '\n'.code.toByte() }) "\n" else "\u0000"
  return sign.takeUnless { waiting.endsWith(it) }
}

/** Finds `ESC ] 7777 ; open ; <url> BEL` (written by the xdg-open shim) in PTY text, across read boundaries. */
class BrowserLinkScanner {
  private var tail = ""

  fun scan(text: String): List<String> {
    val all = tail + text
    var end = 0
    val urls = PATTERN.findAll(all).map { end = it.range.last + 1; it.groupValues[1] }.toList()
    val rest = all.substring(end)
    // An unfinished request starts at the last ESC: the url holds no ESC and only BEL ends it.
    val start = rest.lastIndexOf('\u001b')
    tail = if (start >= 0 && rest.length - start <= MAX_TAIL) rest.substring(start) else ""
    return urls
  }

  companion object {
    private val PATTERN = Regex("\u001b\\]7777;open;([^\u0007\u001b]*)\u0007")
    private const val MAX_TAIL = 4096

    fun sequence(url: String) = "\u001b]7777;open;$url\u0007"
  }
}
