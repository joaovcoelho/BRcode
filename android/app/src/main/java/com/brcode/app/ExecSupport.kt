/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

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
