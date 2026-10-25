/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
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
    } else {
      assertFalse("play rc is empty", rc.isNotEmpty())
    }
  }
}
