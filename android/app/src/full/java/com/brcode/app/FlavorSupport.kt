/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.content.Context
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
    val link = File(ctx.filesDir, "bin/brexec")
    link.parentFile?.mkdirs()
    link.delete()
    Os.symlink(lib.path, link.path)
  }
}
