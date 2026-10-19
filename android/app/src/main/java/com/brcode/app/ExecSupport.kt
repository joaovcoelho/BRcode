/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.content.Context
import android.os.Build
import android.system.Os
import java.io.File
import java.io.InputStream
import java.nio.ByteBuffer
import java.nio.CharBuffer
import java.nio.charset.CodingErrorAction
import java.nio.charset.StandardCharsets
import java.util.zip.ZipInputStream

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

// filesDir/bin/<name> -> nativeLibraryDir/lib<target>.so, linked when packaged.
private val EXECUTABLES =
  listOf(
    "node" to "node",
    "git" to "git",
    "python3" to "python3_exec",
    "python" to "python3_exec",
    "rg" to "rg",
    "jq" to "jq",
  )
private val SCRIPTS = listOf("vsix-unpack.js", "brcode-cli.js")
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
  # Scripts in app storage cannot be exec'd (W^X), so `brcode` is a function that hands its JS to node.
  brcode() { node "${'$'}{ENV%/etc/mkshrc}/bin/brcode-cli.js" "${'$'}@"; }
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
    for ((name, target) in EXECUTABLES) {
      val lib = File(libDir, "lib$target.so")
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
    File(ctx.filesDir, GIT_TEMPLATES).mkdirs()
    File(ctx.filesDir, "etc/mkshrc").writeText(MKSHRC)
    writeCaBundle(File(ctx.filesDir, CA_BUNDLE))
    extractPython(ctx)
    prefs.edit().putString(STAMP_KEY, stamp).commit()
    bin
  }

/** OpenSSL CA file (SSL_CERT_FILE): Android names its store by the pre-1.0 subject hash, so CApath cannot use it. */
const val CA_BUNDLE = "etc/cacert.pem"

// ponytail: system CAs only; user-installed CAs (/data/misc/user/0/cacerts-added) are ignored.
private fun writeCaBundle(dest: File) {
  val certs = File("/system/etc/security/cacerts").listFiles()?.sortedBy { it.name } ?: return
  dest.writeText(certs.joinToString("") { runCatching { it.readText() }.getOrDefault("") + "\n" })
}

/**
 * filesDir/python is PYTHONHOME: the shared stdlib.zip plus this ABI's python-<abi>.zip (lib-dynload,
 * sysconfigdata), re-extracted when assets/python/stamp changes. dlopen from filesDir is allowed;
 * only exec is not, which is why the interpreter itself is libpython3_exec.so in nativeLibraryDir.
 */
private fun extractPython(ctx: Context) {
  val stamp =
    runCatching { ctx.assets.open("python/stamp").bufferedReader().use { it.readText().trim() } }.getOrNull() ?: return
  val home = File(ctx.filesDir, "python")
  val mark = File(home, ".stamp")
  if (mark.exists() && mark.readText() == stamp) {
    return
  }
  val abiZip =
    Build.SUPPORTED_ABIS.map { "python/python-$it.zip" }
      .firstOrNull { runCatching { ctx.assets.open(it).close() }.isSuccess } ?: return
  // ponytail: wipes pip-installed site-packages too; move them to a user dir when packages matter.
  home.deleteRecursively()
  for (asset in listOf("python/stdlib.zip", abiZip)) {
    ctx.assets.open(asset).use { unzipTo(it, home) }
  }
  mark.writeText(stamp)
}

/**
 * KTD25: assets/eh/dist.zip (scripts/build-eh.js --android) unzipped to filesDir/eh/dist when
 * assets/eh/stamp changes. Null when the APK ships no assets/eh (the legacy shim runs instead).
 * Throws when the extracted tree has no sidecar.js.
 */
fun extractEh(ctx: Context): File? =
  synchronized(execLock) {
    val stamp =
      runCatching { ctx.assets.open("eh/stamp").bufferedReader().use { it.readText().trim() } }.getOrNull()
        ?: return null
    val dist = File(ctx.filesDir, "eh/dist")
    val mark = File(dist, ".stamp")
    if (!(mark.exists() && mark.readText() == stamp)) {
      dist.deleteRecursively()
      ctx.assets.open("eh/dist.zip").use { unzipTo(it, dist) }
      mark.writeText(stamp)
    }
    val sidecar = File(dist, "sidecar.js")
    if (!sidecar.exists()) {
      throw IllegalStateException("missing ${sidecar.path}")
    }
    dist
  }

/** Extracts a zip stream under dest; an entry that would land outside dest throws. */
fun unzipTo(input: InputStream, dest: File) {
  val root = dest.canonicalFile
  ZipInputStream(input.buffered()).use { zip ->
    while (true) {
      val entry = zip.nextEntry ?: break
      val out = File(root, entry.name).canonicalFile
      require(out.path.startsWith(root.path + File.separator)) { "zip entry escapes: ${entry.name}" }
      if (entry.isDirectory) {
        out.mkdirs()
      } else {
        out.parentFile?.mkdirs()
        out.outputStream().use { zip.copyTo(it) }
      }
    }
  }
}

private val ENV_KEY = Regex("[A-Za-z_][A-Za-z0-9_]*")

/**
 * Bundled git (libgit.so, NO_CURL) for Proc and PTY children: no /etc/gitconfig, an empty template
 * dir instead of the missing /usr/share/git-core/templates, no pager or editor that would hang a pipe.
 */
fun gitEnv(filesDir: File): Map<String, String> =
  mapOf(
    "GIT_EXEC_PATH" to File(filesDir, "bin").path,
    "GIT_CONFIG_NOSYSTEM" to "1",
    "GIT_TEMPLATE_DIR" to File(filesDir, GIT_TEMPLATES).path,
    "GIT_PAGER" to "cat",
    "GIT_EDITOR" to "true",
    "HOME" to File(filesDir, "home").path,
  )

const val GIT_TEMPLATES = "etc/git-templates"

/**
 * Node children (sidecar, extension host, vsix-unpack downloads, terminal node): Node's happy
 * eyeballs gives each connect attempt 250 ms. The AVD has no IPv6 and its IPv4 connect is slower
 * than that, so dual-stack hosts (the Open VSX CDN) timed out; mobile data does the same.
 * ponytail: one fixed 2500 ms for every child; a setting if a network needs another value.
 */
fun nodeEnv(existing: String?): Map<String, String> =
  mapOf("NODE_OPTIONS" to listOfNotNull(existing?.takeIf { it.isNotBlank() }, NODE_CONNECT_ATTEMPT).joinToString(" "))

const val NODE_CONNECT_ATTEMPT = "--network-family-autoselection-attempt-timeout=2500"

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
