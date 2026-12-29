/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import java.io.File
import java.nio.file.Files
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class PreviewPagesTest {
  private lateinit var root: File
  private lateinit var outside: File

  @Before
  fun setUp() {
    root = Files.createTempDirectory("folder").toFile()
    outside = Files.createTempDirectory("outside").toFile()
    File(outside, "secret.txt").writeText("s")
    File(root, "dash").mkdirs()
    File(root, "dash/data.json").writeText("{}")
    File(root, ".env").writeText("KEY=1")
    File(root, ".git").mkdirs()
    File(root, ".git/config").writeText("x")
    Files.createSymbolicLink(File(root, "link.txt").toPath(), File(outside, "secret.txt").toPath())
    Files.createSymbolicLink(File(root, "env.txt").toPath(), File(root, ".env").toPath())
  }

  @After
  fun tearDown() {
    root.deleteRecursively()
    outside.deleteRecursively()
  }

  @Test
  fun aFileOfTheFolderIsFound() {
    val found = pageFile(root.path, "/dash/data.json") as PageFile.Found
    assertEquals(File(root, "dash/data.json").canonicalFile, found.file)
    assertTrue(pageFile(root.path, "/dash/none.json") is PageFile.Missing)
    assertTrue(pageFile(root.path, "/dash") is PageFile.Missing)
  }

  @Test
  fun hiddenFilesAndFilesOutsideAreRefusedAlsoThroughLinks() {
    for (path in listOf("/.env", "/.git/config", "/dash/../.env", "/../${outside.name}/secret.txt", "/link.txt", "/env.txt", "/dash/\u0000")) {
      assertTrue(path, pageFile(root.path, path) is PageFile.Refused)
    }
  }

  @Test
  fun withoutTheUsersYesThePolicyLetsNoScriptRun() {
    val off = pageHeaders(false).getValue("Content-Security-Policy")
    assertTrue(off.startsWith("default-src 'none';"))
    assertFalse(off.contains("script-src"))
    assertFalse(off.contains("connect-src"))
    val on = pageHeaders(true).getValue("Content-Security-Policy")
    assertFalse(on.contains("http:"))
    assertTrue(on.contains("connect-src 'self' https: wss:"))
  }

  @Test
  fun theStampChangesWithAFileThePageUses() {
    val page = PreviewPages.Page(root.path, "dash/index.html", "", true)
    PreviewPages.put("a", page)
    page.used += File(root, "dash/data.json").path
    val before = PreviewPages.stamp("a")
    File(root, "dash/data.json").writeText("{\"a\":1}")
    assertNotEquals(before, PreviewPages.stamp("a"))
    PreviewPages.put("a", PreviewPages.Page(root.path, "dash/index.html", "new", true))
    assertTrue(PreviewPages.stamp("a").contains("data.json"))
    PreviewPages.remove("a")
    assertEquals("", PreviewPages.stamp("a"))
  }

  @Test
  fun thePhonesOwnServersAreLocal() {
    for (host in listOf("127.0.0.1", "localhost", "0.0.0.0", "[::1]", "127.8.8.8", "[::ffff:7f00:1]", "app.localhost")) assertTrue(host, isThisPhone(host))
    assertFalse(isThisPhone("example.com"))
  }
}
