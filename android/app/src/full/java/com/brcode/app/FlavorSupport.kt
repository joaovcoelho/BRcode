/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.content.Context
import android.net.ConnectivityManager
import android.os.Build
import android.system.Os
import java.io.File

/**
 * full flavor: run a user-installed native program from the terminal.
 *
 * Android allows exec only from the APK's nativeLibraryDir (W^X). A downloaded program lives in app
 * storage, which cannot be exec'd. So BRcode ships `libbrexec.so` in nativeLibraryDir and symlinks it
 * as filesDir/bin/brexec. brexec is exec'd from the allowed dir and then loads the target program by
 * mmap (allowed for app-storage files, like dlopen): a static ELF is mapped and started in-process;
 * a dynamic bionic ELF is handed to /system/bin/linker64. This mirrors how the system linker works and
 * is scoped entirely to the full flavor, which is why full cannot ship on Google Play.
 */
object FlavorSupport {
  const val HAS_LOADER = true

  /**
   * Shell lines (bash and mksh compatible) sourced at terminal start. `brexec` runs an ELF through the
   * loader; `__brcode_elf` reports whether a file is a native program so wrappers can route it.
   */
  fun loaderRcLines(filesDir: File): String {
    val brexec = File(filesDir, "bin/brexec").path
    return """
      # full flavor: run a downloaded native program through the BRcode loader (see FlavorSupport.kt).
      brexec() { "$brexec" "${'$'}@"; }
      """.trimIndent() + "\n"
  }

  /** Symlink filesDir/bin/brexec to nativeLibraryDir/libbrexec.so, like ExecSupport does for node and git. */
  fun prepareLoader(ctx: Context) {
    val lib = File(ctx.applicationInfo.nativeLibraryDir, "libbrexec.so")
    if (!lib.exists()) {
      return
    }
    link(lib, File(ctx.filesDir, "bin/brexec"))
  }

  /**
   * musl CPython 3.13 becomes `python`, `python3` and `python3.13`, so pip installs PyPI musllinux
   * wheels (scripts/fetch-android-python-musl.js). The bionic 3.14 stays as `python3.14`. Runs after
   * extractPython: both share PYTHONHOME (filesDir/python) under versioned stdlib dirs. Skipped, so
   * `python` stays the bionic 3.14, when this ABI has no musl runtime or filesDir is not the path baked
   * into the interpreter's PT_INTERP.
   */
  fun preparePython(ctx: Context) {
    val libDir = ctx.applicationInfo.nativeLibraryDir
    val loader = File(libDir, "libld-musl.so")
    val python = File(libDir, "libpython3.13_musl.so")
    val zip = "python-musl/python-musl-${Build.SUPPORTED_ABIS[0]}.zip"
    val stamp =
      runCatching { ctx.assets.open("python-musl/stamp").bufferedReader().use { it.readText().trim() } }.getOrNull()
    // ponytail: PT_INTERP holds the user-0 path; a secondary Android user keeps the bionic python.
    if (!loader.exists() || !python.exists() || stamp == null || ctx.filesDir.canonicalPath != File(MUSL_FILES).canonicalPath) {
      return
    }
    link(loader, File(ctx.filesDir, "bin/$MUSL_LOADER"))
    for (name in listOf("python", "python3", "python3.13")) {
      link(python, File(ctx.filesDir, "bin/$name"))
    }
    // musl reads <loader dir>/../etc/ld-musl-aarch64.path for its library search path.
    File(ctx.filesDir, "etc/ld-musl-aarch64.path").writeText(File(ctx.filesDir, "python/lib").path + "\n")
    val home = File(ctx.filesDir, "python")
    val mark = File(home, ".stamp-musl")
    if (!(mark.exists() && mark.readText() == stamp)) {
      ctx.assets.open(zip).use { unzipTo(it, home) }
      mark.writeText(stamp)
    }
  }

  /**
   * filesDir/etc/resolv.conf, the file our musl build reads in place of /etc/resolv.conf (Android has
   * none): the active network's DNS servers. Rewritten before every spawn, so a network change applies
   * to the next process.
   */
  fun refreshDns(ctx: Context) {
    val cm = ctx.getSystemService(ConnectivityManager::class.java) ?: return
    val servers = cm.getLinkProperties(cm.activeNetwork)?.dnsServers?.mapNotNull { it.hostAddress } ?: return
    if (servers.isNotEmpty()) {
      File(ctx.filesDir, "etc/resolv.conf").writeText(resolvConf(servers))
    }
  }

  private fun link(target: File, link: File) {
    link.parentFile?.mkdirs()
    link.delete()
    Os.symlink(target.path, link.path)
  }

  private const val MUSL_FILES = "/data/data/com.brcode.app/files"
  private const val MUSL_LOADER = "ld-musl-aarch64.so.1"
}
