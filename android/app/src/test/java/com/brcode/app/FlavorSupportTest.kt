/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Runs per variant: testPlayDebugUnitTest sees the play stub, testFullDebugUnitTest the full loader. */
class FlavorSupportTest {
  @Test
  fun hasLoaderMatchesBuildConfig() {
    assertEquals(BuildConfig.LOADER, FlavorSupport.HAS_LOADER)
  }

  @Test
  fun loaderRcMatchesFlavor() {
    val rc = FlavorSupport.loaderRcLines(File("/data/data/com.brcode.app/files"))
    if (FlavorSupport.HAS_LOADER) {
      assertTrue("full rc defines brexec", rc.contains("brexec()"))
      assertTrue("full rc points at the loader symlink", rc.contains("/bin/brexec"))
    }
  }

  @Test
  fun playShellExplainsARefusedProgramOnce() {
    if (FlavorSupport.HAS_LOADER) return
    val rc = FlavorSupport.loaderRcLines(File("/unused"))
    val script = rc + "(exit 126); __brcode_126; (exit 126); __brcode_126; echo code=${'$'}?"
    val process = ProcessBuilder("bash", "--norc", "-c", script).redirectErrorStream(true).start()
    val out = process.inputStream.bufferedReader().readText()
    assertEquals(1, out.split("BRcode Play edition").size - 1)
    assertTrue("the exit code is kept", out.contains("code=126"))
  }
}
