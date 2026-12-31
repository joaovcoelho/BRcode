/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class OutputSignTest {
  private val marks = CommandEndScanner()
  private val mark = "\u001b]633;D\u0007"

  private fun sign(chunk: String, waiting: String = ""): String? {
    val bytes = chunk.toByteArray()
    marks.scan(bytes, bytes.size)
    return outputSign(bytes, marks.rest, bytes.size, waiting)
  }

  @Test fun markerLast() {
    assertNull(sign("done\n$mark"))
    assertNull(sign("done\u001b]633;D\u001b\\"))
  }

  @Test fun newLineAfterMarker() {
    assertEquals("\n", sign("${mark}a\nb"))
    assertEquals("\u0000", sign("a\n${mark}$ "))
  }

  @Test fun splitMarker() {
    assertEquals("\n", sign("out\n\u001b]63"))
    assertNull(sign("3;D\u0007"))
    assertNull(sign("\u001b]633;D\u001b"))
    assertNull(sign("\\"))
  }

  @Test fun plainText() {
    assertEquals("\u0000", sign("ls"))
    assertEquals("\n", sign("a\r\n"))
    assertNull(sign("ls", "\u0000"))
    assertNull(sign("a\n", "x\n"))
    assertEquals("\n", sign("a\n", "\u0000"))
  }

  @Test fun emptyChunk() {
    assertNull(sign(""))
  }
}
