/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.content.Context
import android.system.Os
import java.io.File
import java.nio.ByteBuffer
import java.nio.CharBuffer
import java.nio.charset.CodingErrorAction
import java.nio.charset.StandardCharsets

/** Decodes a UTF-8 byte stream read in chunks, carrying a split multibyte sequence to the next chunk. */
class Utf8Stream {
  private val decoder =
    StandardCharsets.UTF_8.newDecoder()
      .onMalformedInput(CodingErrorAction.REPLACE)
      .onUnmappableCharacter(CodingErrorAction.REPLACE)
  private var carry = ByteArray(0)

  fun decode(bytes: ByteArray, n: Int): String = run(bytes, n, false)

  /** Call once at EOF: a dangling partial sequence becomes U+FFFD. */
  fun finish(): String = run(ByteArray(0), 0, true)

  private fun run(bytes: ByteArray, n: Int, eof: Boolean): String {
    val input = ByteBuffer.allocate(carry.size + n)
    input.put(carry).put(bytes, 0, n)
    input.flip()
    // UTF-8 never yields more chars than bytes, replacements included.
    val out = CharBuffer.allocate(input.remaining() + 1)
    decoder.decode(input, out, eof)
    if (eof) {
      decoder.flush(out)
      decoder.reset()
    }
    carry = ByteArray(input.remaining()).also { input.get(it) }
    out.flip()
    return out.toString()
  }
}

/** nativeLibraryDir moves on every update and lastUpdateTime changes on every install. */
fun execStamp(nativeLibraryDir: String, lastUpdateTime: Long): String =
  "$nativeLibraryDir|$lastUpdateTime"

fun farmStale(stored: String?, current: String): Boolean = stored != current

// jniLibs/<abi>/lib<name>.so, linked as filesDir/bin/<name> when packaged.
private val EXECUTABLES = listOf("node", "git")
private val SCRIPTS = listOf("eh-bootstrap.js", "vsix-unpack.js")
private const val PREFS = "brcode.exec"
private const val STAMP_KEY = "binStamp"
private val execLock = Any()

/**
 * Default interactive profile, passed as ENV to /system/bin/sh (mksh). The prompt starts with
 * the command-end marker OSC 633;D (KTD23), hidden from mksh's width count by the \1 delimiters.
 */
val MKSHRC =
  """
  # BRcode shell profile (ENV). Rewritten on every app update.
  PS1=${'$'}'\1\r\1\e]633;D\a\1''${'$'}{PWD##*/} ${'$'} '
  """.trimIndent() + "\n"

/**
 * filesDir/bin: fixed names for executables shipped as jniLibs (`node` -> nativeLibraryDir/libnode.so)
 * plus the JS assets Node runs (sibling of `node`, see extHost.ts and extensions.ts).
 * SELinux checks the symlink target, so exec through it is allowed. Also writes filesDir/etc/mkshrc
 * and creates filesDir/home. Rebuilt when the install stamp changes; shared by Proc and Pty.
 */
fun prepareExecDirs(ctx: Context): File =
  synchronized(execLock) {
    val libDir = ctx.applicationInfo.nativeLibraryDir
    val bin = File(ctx.filesDir, "bin")
    File(ctx.filesDir, "home").mkdirs()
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
    File(ctx.filesDir, "etc").mkdirs()
    File(ctx.filesDir, "etc/mkshrc").writeText(MKSHRC)
    prefs.edit().putString(STAMP_KEY, stamp).commit()
    bin
  }

private val ENV_KEY = Regex("[A-Za-z_][A-Za-z0-9_]*")

/** Child environment: the app's own env (ANDROID_*, BOOTCLASSPATH) overlaid with valid caller keys. */
fun mergeEnv(base: Map<String, String>, overlay: Map<String, Any?>): Array<String> {
  val env = LinkedHashMap(base)
  for ((key, value) in overlay) {
    if (ENV_KEY.matches(key)) {
      env[key] = value?.toString() ?: ""
    }
  }
  return env.map { (k, v) -> "$k=$v" }.toTypedArray()
}
