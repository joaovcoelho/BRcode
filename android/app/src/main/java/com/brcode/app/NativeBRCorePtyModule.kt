/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import com.brcode.specs.NativeBRCorePtySpec
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap

class NativeBRCorePtyModule(reactContext: ReactApplicationContext) :
  NativeBRCorePtySpec(reactContext) {

  override fun spawn(
    cwd: String,
    cols: Double,
    rows: Double,
    env: ReadableMap,
    shell: String,
    promise: Promise,
  ) {
    promise.reject("NOT_IMPLEMENTED", "PTY not available until Native/03")
  }

  override fun write(sessionId: String, bytes: String, promise: Promise) {
    promise.reject("NOT_IMPLEMENTED", "PTY not available until Native/03")
  }

  override fun resize(sessionId: String, cols: Double, rows: Double, promise: Promise) {
    promise.reject("NOT_IMPLEMENTED", "PTY not available until Native/03")
  }

  override fun kill(sessionId: String, promise: Promise) {
    promise.reject("NOT_IMPLEMENTED", "PTY not available until Native/03")
  }

  companion object {
    const val NAME = NativeBRCorePtySpec.NAME
  }
}
