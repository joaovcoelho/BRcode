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
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test

class BrcodeWebViewClientTest {
  private lateinit var filesDir: File
  private lateinit var outside: File

  @Before
  fun setUp() {
    filesDir = Files.createTempDirectory("files").toFile()
    outside = Files.createTempDirectory("outside").toFile()
    File(outside, "secret.txt").writeText("s")
    for (n in listOf("a", "b")) {
      File(filesDir, "extensions/$n").mkdirs()
      File(filesDir, "extensions/$n/main.js").writeText(n)
    }
  }

  @After
  fun tearDown() {
    filesDir.deleteRecursively()
    outside.deleteRecursively()
  }

  private fun resolve(path: String, root: File) = resolveResource(path, listOf(root.path), filesDir.path)

  @Test
  fun fileInsideRootResolves() {
    val file = File(filesDir, "extensions/a/main.js")
    assertEquals(file.canonicalFile, resolve(file.path, File(filesDir, "extensions/a")))
  }

  @Test
  fun dotDotEscapeIsRefused() {
    val root = File(filesDir, "extensions/a")
    assertNull(resolve(root.path + "/../b/main.js", root))
  }

  @Test
  fun symlinkPointingOutsideIsRefused() {
    val root = File(filesDir, "extensions/a")
    Files.createSymbolicLink(File(root, "link.txt").toPath(), File(outside, "secret.txt").toPath())
    assertNull(resolve(File(root, "link.txt").path, root))
  }

  @Test
  fun rootOutsideFilesDirIsRefused() {
    assertNull(resolve(File(outside, "secret.txt").path, outside))
  }

  @Test
  fun otherExtensionFolderIsRefused() {
    assertNull(resolve(File(filesDir, "extensions/b/main.js").path, File(filesDir, "extensions/a")))
  }

  @Test
  fun userSettingsFolderIsRefusedEvenAsRoot() {
    File(filesDir, "user").mkdirs()
    val settings = File(filesDir, "user/user-settings.json")
    settings.writeText("{}")
    assertNull(resolve(settings.path, File(filesDir, "user")))
    assertNull(resolve(settings.path, filesDir))
  }

  @Test
  fun nullPathIsRefused() {
    assertNull(resolveResource(null, listOf(filesDir.path), filesDir.path))
  }

  @Test
  fun onlyLoopbackHostsPassThrough() {
    assertEquals(true, isLoopback("127.0.0.1"))
    assertEquals(true, isLoopback("localhost"))
    assertEquals(false, isLoopback("127.0.0.1.evil.com"))
    assertEquals(false, isLoopback("example.com"))
  }

  private val token = "0123456789abcdef0123456789abcdef"

  private fun pageBytes(handle: String = "h1", name: String = token) =
    File(filesDir, "eh/page-bytes/$handle/$name").apply {
      parentFile!!.mkdirs()
      writeText("pdf")
    }

  private fun take(viewHandle: String?, vararg path: String, origin: String? = null) =
    takePageBytes(filesDir.path, viewHandle, path.toList(), origin)?.use { it.readBytes().decodeToString() }

  @Test
  fun pageBytesGoOnceToTheirPageAndAreDeleted() {
    val file = pageBytes()
    assertEquals("pdf", take("h1", "h1", "bytes", token))
    assertEquals(false, file.exists())
    assertNull(take("h1", "h1", "bytes", token))
  }

  @Test
  fun pageBytesAreRefusedToOtherPagesAndOrigins() {
    val file = pageBytes()
    assertNull(take("h2", "h1", "bytes", token))
    assertNull(take("h2", "h2", "bytes", token))
    assertNull(take(null, "h1", "bytes", token))
    assertNull(take("h1", "h1", "bytes", token, origin = "https://evil.example"))
    assertNull(take("h1", "h1", "bytes", token, origin = "null"))
    assertEquals(true, file.exists())
    assertEquals("pdf", take("h1", "h1", "bytes", token, origin = "http://localhost"))
  }

  @Test
  fun aTokenOrHandleOfAnotherShapeNamesNoFile() {
    pageBytes()
    File(filesDir, "secret").writeText("s")
    for (bad in listOf("", "..", "../../../secret", token.uppercase(), token.dropLast(1), "$token/x")) {
      assertNull(take("h1", "h1", "bytes", bad))
    }
    assertNull(take("..", "..", "bytes", token))
    assertNull(take("h1", "h1", "bytes"))
    assertNull(take("h1", "h1", "other", token))
  }
}
