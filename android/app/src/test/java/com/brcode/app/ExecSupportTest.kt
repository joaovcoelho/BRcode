/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ExecSupportTest {
  @Test
  fun multibyteSplitAcrossChunksDecodes() {
    val bytes = "a€b😀c".toByteArray(Charsets.UTF_8)
    for (cut in 0..bytes.size) {
      val stream = Utf8Stream()
      val text =
        stream.decode(bytes.copyOfRange(0, cut), cut) +
          stream.decode(bytes.copyOfRange(cut, bytes.size), bytes.size - cut) +
          stream.finish()
      assertEquals("cut=$cut", "a€b😀c", text)
    }
  }

  @Test
  fun truncatedTailBecomesReplacementAtEof() {
    val stream = Utf8Stream()
    val euro = "€".toByteArray(Charsets.UTF_8)
    assertEquals("", stream.decode(euro, 2))
    assertEquals("�", stream.finish())
  }

  @Test
  fun farmRebuildsWhenNativeLibraryDirOrInstallChanges() {
    val current = execStamp("/data/app/~~A/com.brcode.app-1/lib/x86_64", 100L)
    assertTrue(farmStale(null, current))
    assertFalse(farmStale(current, current))
    assertTrue(farmStale(execStamp("/data/app/~~B/com.brcode.app-2/lib/x86_64", 100L), current))
    assertTrue(farmStale(execStamp("/data/app/~~A/com.brcode.app-1/lib/x86_64", 99L), current))
  }
}
