/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class PtySpawnArgsTest {
  private val shell = File.createTempFile("shell", null).apply { deleteOnExit() }.path

  @Test
  fun argsFollowTheShell() {
    assertEquals(listOf(shell, "-c", "echo hi"), ptyArgv(shell, listOf("-c", "echo hi"), false).toList())
  }

  @Test
  fun noArgsKeepArgvAsTheShell() {
    assertEquals(listOf(shell), ptyArgv(shell, emptyList(), false).toList())
  }

  @Test
  fun unsetEnvRemovesBaseAndOverlayNames() {
    val env = mergeEnv(mapOf("FOO" to "1", "KEEP" to "2"), mapOf("BAR" to "3"), listOf("FOO", "BAR"))
    assertEquals(listOf("KEEP=2"), env.toList())
  }

  @Test
  fun strictMissingShellFails() {
    assertThrows(IllegalArgumentException::class.java) { ptyArgv("$shell.missing", emptyList(), true) }
  }

  @Test
  fun missingShellFallsBackToSystemSh() {
    assertEquals(listOf("/system/bin/sh", "-l"), ptyArgv("$shell.missing", listOf("-l"), false).toList())
  }
}
