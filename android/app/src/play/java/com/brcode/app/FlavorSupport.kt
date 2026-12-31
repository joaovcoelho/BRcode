/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.content.Context
import com.facebook.react.bridge.Promise

/**
 * play flavor: no loader. The Google Play build ships no way to run a downloaded native program, so this
 * adds only a notice to the shell and installs nothing. The full flavor's FlavorSupport provides the real loader.
 */
object FlavorSupport {
  const val HAS_LOADER = false

  /**
   * No loader shell functions in the play build. Android refuses to run a program stored by the app
   * (exit code 126); the shell says why, once. The line is first in PROMPT_COMMAND to see that code.
   */
  fun loaderRcLines(@Suppress("UNUSED_PARAMETER") filesDir: java.io.File): String =
    """
    __brcode_126() { local r=${'$'}?; if [ ${'$'}r = 126 ] && [ -z "${'$'}__brcode_told" ]; then __brcode_told=1; echo 'BRcode Play edition: Android does not run programs stored by the app, so downloaded programs cannot run. Run a script with its interpreter, for example: bash script.sh' >&2; fi; return ${'$'}r; }
    [[ ${'$'}PROMPT_COMMAND == __brcode_126* ]] || PROMPT_COMMAND="__brcode_126${'$'}{PROMPT_COMMAND:+;${'$'}PROMPT_COMMAND}"
    """.trimIndent() + "\n"

  /** Nothing to prepare in the play build. */
  fun prepareLoader(@Suppress("UNUSED_PARAMETER") ctx: Context) {}

  /**
   * The play build keeps the bionic Python as `python` (no musl runtime) and keeps pip from installing
   * native code: sitecustomize.py reaches virtual environments, the .pth file pip's build environments.
   */
  fun prepareMusl(ctx: Context) {
    // Beside python3.x, this folder holds libz.so.1, a file.
    for (lib in java.io.File(ctx.filesDir, "python/lib").listFiles { it -> it.isDirectory && it.name.startsWith("python3.") }.orEmpty()) {
      ctx.assets.open("_brcode_play.py").use { input -> java.io.File(lib, "_brcode_play.py").outputStream().use { input.copyTo(it) } }
      java.io.File(lib, "sitecustomize.py").writeText("import _brcode_play\n")
      java.io.File(lib, "site-packages").apply { mkdirs() }.resolve("_brcode_play.pth").writeText("import _brcode_play\n")
    }
  }

  /** No musl resolver in the play build. */
  fun refreshDns(@Suppress("UNUSED_PARAMETER") ctx: Context) {}

  /** The play build never downloads or installs an APK. */
  fun installUpdate(
    @Suppress("UNUSED_PARAMETER") ctx: Context,
    @Suppress("UNUSED_PARAMETER") url: String,
    @Suppress("UNUSED_PARAMETER") sha256: String,
    promise: Promise,
  ) {
    promise.reject("UNSUPPORTED", "updates install through Google Play")
  }

  /** No exec layer in the play build: Android refuses to start a downloaded program directly. */
  fun execEnv(@Suppress("UNUSED_PARAMETER") ctx: Context): Map<String, String> = emptyMap()
}
