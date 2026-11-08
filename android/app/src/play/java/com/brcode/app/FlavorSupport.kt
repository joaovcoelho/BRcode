/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.content.Context
import com.facebook.react.bridge.Promise

/**
 * play flavor: no loader. The Google Play build never runs a downloaded native program, so this adds
 * nothing to the shell and installs nothing. The full flavor's FlavorSupport provides the real loader.
 */
object FlavorSupport {
  const val HAS_LOADER = false

  /** No loader shell functions in the play build. */
  fun loaderRcLines(@Suppress("UNUSED_PARAMETER") filesDir: java.io.File): String = ""

  /** Nothing to prepare in the play build. */
  fun prepareLoader(@Suppress("UNUSED_PARAMETER") ctx: Context) {}

  /** The play build keeps the bionic Python as `python`: no musl runtime (no downloaded native wheels). */
  fun prepareMusl(@Suppress("UNUSED_PARAMETER") ctx: Context) {}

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

  /** No exec layer in the play build: it never runs a downloaded program. */
  fun execEnv(@Suppress("UNUSED_PARAMETER") ctx: Context): Map<String, String> = emptyMap()
}
