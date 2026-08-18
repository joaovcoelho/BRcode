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
import java.util.concurrent.TimeUnit

class NativeBRCoreProcModule(reactContext: ReactApplicationContext) :
  NativeBRCoreProcSpec(reactContext) {

  override fun which(name: String, promise: Promise) {
    if (name.isBlank()) {
      promise.reject("EMPTY", "empty name")
      return
    }
    Thread {
      try {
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
          ProcessBuilder(argv)
            .directory(java.io.File(cwd))
            .start()
        val done = proc.waitFor(8, TimeUnit.SECONDS)
        if (!done) {
          proc.destroyForcibly()
          promise.reject("TIMEOUT", "command timed out")
          return@Thread
        }
        val row = Arguments.createMap()
        row.putString("stdout", proc.inputStream.bufferedReader().readText())
        row.putString("stderr", proc.errorStream.bufferedReader().readText())
        row.putInt("exitCode", proc.exitValue())
        promise.resolve(row)
      } catch (err: Exception) {
        promise.reject("EXEC_FAILED", err.message, err)
      }
    }.start()
  }

  companion object {
    const val NAME = NativeBRCoreProcSpec.NAME

    private fun shellQuote(text: String): String =
      "'" + text.replace("'", "'\\''") + "'"
  }
}
