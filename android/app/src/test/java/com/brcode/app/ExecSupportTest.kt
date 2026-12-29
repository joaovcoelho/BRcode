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
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.file.Files
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

class ExecSupportTest {
  @Test
  fun multibyteSplitAcrossChunksDecodes() {
    val bytes = "a\u20ACb\uD83D\uDE00c".toByteArray(Charsets.UTF_8)
    for (cut in 0..bytes.size) {
      val stream = Utf8Stream()
      val text =
        stream.decode(bytes.copyOfRange(0, cut), cut) +
          stream.decode(bytes.copyOfRange(cut, bytes.size), bytes.size - cut) +
          stream.finish()
      assertEquals("cut=$cut", "a\u20ACb\uD83D\uDE00c", text)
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

  @Test
  fun mergeEnvOverlaysValidKeysOnly() {
    val env = mergeEnv(mapOf("PATH" to "/system/bin", "ANDROID_DATA" to "/data"),
      mapOf("PATH" to "/f/bin:/system/bin", "bad key" to "x", "HOME" to null))
    assertEquals(listOf("PATH=/f/bin:/system/bin", "ANDROID_DATA=/data", "HOME="), env.toList())
  }

  @Test
  fun gitEnvPointsGitAtAppPrivateDirsAndNeverPrompts() {
    val env = gitEnv(File("/data/user/0/com.brcode.app/files"))
    assertEquals("/data/user/0/com.brcode.app/files/bin", env["GIT_EXEC_PATH"])
    assertEquals("1", env["GIT_CONFIG_NOSYSTEM"])
    assertEquals("/data/user/0/com.brcode.app/files/etc/git-templates", env["GIT_TEMPLATE_DIR"])
    assertEquals("cat", env["GIT_PAGER"])
    assertEquals("true", env["GIT_EDITOR"])
    assertEquals("/data/user/0/com.brcode.app/files/home", env["HOME"])
  }

  @Test
  fun mkshrcPromptEmitsCommandEndMarker() {
    assertTrue(MKSHRC.contains("PS1="))
    assertTrue(MKSHRC.contains("\\e]633;D\\a"))
    assertTrue(MKSHRC.contains("PWD##*/"))
  }

  @Test
  fun bashrcKeepsTheCommandEndMarker() {
    assertTrue(BASHRC.contains("633;D"))
    // A carriage return would put the prompt over output that has no newline at its end.
    assertFalse(BASHRC.contains("\\r"))
    assertTrue(BASHRC.contains("brcode()"))
    assertTrue(BASHRC.contains("BRCODE_PROMPT_NAME"))
    assertTrue(BASHRC.contains("ls --color=auto"))
    assertTrue(USER_BASHRC.contains("BRCODE_RC"))
  }

  private fun zipOf(vararg entries: Pair<String, String>): ByteArrayInputStream {
    val bytes = ByteArrayOutputStream()
    ZipOutputStream(bytes).use { zip ->
      for ((name, text) in entries) {
        zip.putNextEntry(ZipEntry(name))
        zip.write(text.toByteArray())
        zip.closeEntry()
      }
    }
    return ByteArrayInputStream(bytes.toByteArray())
  }

  @Test
  fun unzipToExtractsNestedEntriesAndRejectsEscapes() {
    val dest = Files.createTempDirectory("unzip").toFile()
    try {
      unzipTo(zipOf("lib/python3.14/os.py" to "x = 1\n"), dest)
      assertEquals("x = 1\n", dest.resolve("lib/python3.14/os.py").readText())
      val escaped = runCatching { unzipTo(zipOf("../evil" to "x"), dest) }
      assertTrue(escaped.exceptionOrNull() is IllegalArgumentException)
      assertFalse(dest.resolveSibling("evil").exists())
    } finally {
      dest.deleteRecursively()
    }
  }

  @Test
  fun nodeEnvAppendsTheConnectAttemptTimeoutToExistingOptions() {
    assertEquals(mapOf("NODE_OPTIONS" to NODE_CONNECT_ATTEMPT), nodeEnv(null))
    assertEquals(mapOf("NODE_OPTIONS" to "--max-old-space-size=512 $NODE_CONNECT_ATTEMPT"), nodeEnv("--max-old-space-size=512"))
  }

  @Test
  fun toolEnvKeepsUserInstallsOutsideThePythonHome() {
    val files = File("/data/user/0/com.brcode.app/files")
    val env = toolEnv(files, "play")
    assertFalse(env.getValue("PYTHONUSERBASE").startsWith(File(files, "python").path))
    assertEquals(File(files, "home/.local").path, env["PYTHONUSERBASE"])
    assertEquals(File(files, "npm/package").path, env["BRCODE_NPM"])
  }

  @Test
  fun toolEnvTargetsLinuxMuslOnlyInTheFullFlavor() {
    val full = toolEnv(File("/f"), "full")
    assertEquals("linux", full["npm_config_os"])
    assertEquals("musl", full["npm_config_libc"])
    assertEquals(null, toolEnv(File("/f"), "play")["npm_config_libc"])
    assertEquals("arm64", npmCpu("aarch64"))
    assertEquals("x64", npmCpu("amd64"))
  }

  @Test
  fun toolEnvPointsBrowserAtTheXdgOpenLink() {
    assertEquals("/f/bin/xdg-open", toolEnv(File("/f"), "play")["BROWSER"])
  }

  @Test
  fun toolEnvPassesTheFlavorThrough() {
    assertEquals("play", toolEnv(File("/f"), "play")["BRCODE_FLAVOR"])
    assertEquals("full", toolEnv(File("/f"), "full")["BRCODE_FLAVOR"])
  }

  @Test
  fun nodeEnvRequiresThePreloadOnce() {
    val pre = "/f/bin/$NODE_PRELOAD"
    assertEquals(mapOf("NODE_OPTIONS" to "--require=$pre $NODE_CONNECT_ATTEMPT"), nodeEnv(null, pre))
    // A child of a child already carries both: nothing is added twice.
    assertEquals(mapOf("NODE_OPTIONS" to "--require=$pre $NODE_CONNECT_ATTEMPT"), nodeEnv("--require=$pre $NODE_CONNECT_ATTEMPT", pre))
  }

  @Test
  fun nodePreloadIsNullUntilTheAssetIsInPlace() {
    val files = Files.createTempDirectory("files").toFile()
    try {
      assertEquals(null, nodePreload(files))
      File(files, "bin").mkdirs()
      File(files, "bin/$NODE_PRELOAD").writeText("")
      assertEquals(File(files, "bin/$NODE_PRELOAD").path, nodePreload(files))
    } finally {
      files.deleteRecursively()
    }
  }

  @Test
  fun npmBinsWrapOnlyNodeScripts() {
    val prefix = Files.createTempDirectory("local").toFile()
    try {
      val modules = File(prefix, "lib/node_modules").apply { mkdirs() }
      File(modules, "cli.js").writeText("#!/usr/bin/env node\n")
      File(modules, "native").writeText("\u007FELF")
      val bin = File(prefix, "bin").apply { mkdirs() }
      Files.createSymbolicLink(File(bin, "js").toPath(), File("../lib/node_modules/cli.js").toPath())
      Files.createSymbolicLink(File(bin, "native").toPath(), File("../lib/node_modules/native").toPath())
      File(bin, "http").writeText("#!python\n")
      val rc = File(prefix, "rc").apply { writeText(BASHRC) }
      val out = ProcessBuilder("bash", "-c", ". \"$1\"; for n in js native http; do echo \"${'$'}n=${'$'}(type -t ${'$'}n)\"; done", "-", rc.path)
        .apply { environment()["npm_config_prefix"] = prefix.path }
        .start().inputStream.bufferedReader().readText()
      assertEquals("js=function\nnative=\nhttp=\n", out)
    } finally {
      prefix.deleteRecursively()
    }
    // Play policy: the shared profile never names the loader.
    assertFalse(BASHRC.contains("brexec") || MKSHRC.contains("brexec"))
  }

  @Test
  fun buildFlavorFollowsTheVariant() {
    assertEquals(if (BuildConfig.LOADER) "full" else "play", BUILD_FLAVOR)
  }

  @Test
  fun installPipUnzipsTheBundledWheelIntoUserSiteAndKeepsAnExistingPip() {
    val files = Files.createTempDirectory("files").toFile()
    try {
      assertFalse(installPip(files))
      val bundled = File(files, "python/lib/python3.14/ensurepip/_bundled").apply { mkdirs() }
      File(bundled, "pip-26.2.1-py3-none-any.whl").outputStream().use { zipOf("pip/__init__.py" to "v1\n").copyTo(it) }
      assertTrue(installPip(files))
      val init = File(files, "home/.local/lib/python3.14/site-packages/pip/__init__.py")
      assertEquals("v1\n", init.readText())
      init.writeText("upgraded\n")
      installPip(files)
      assertEquals("upgraded\n", init.readText())
    } finally {
      files.deleteRecursively()
    }
  }

  @Test
  fun installPipCoversEveryPythonVersionAndSkipsABasePip() {
    val files = Files.createTempDirectory("files").toFile()
    try {
      for (py in listOf("python3.13", "python3.14")) {
        val bundled = File(files, "python/lib/$py/ensurepip/_bundled").apply { mkdirs() }
        File(bundled, "pip-26.2.1-py3-none-any.whl").outputStream().use { zipOf("pip/__init__.py" to "$py\n").copyTo(it) }
      }
      File(files, "python/lib/python3.13/site-packages/pip").mkdirs()
      assertTrue(installPip(files))
      assertFalse(File(files, "home/.local/lib/python3.13/site-packages/pip").exists())
      assertEquals("python3.14\n", File(files, "home/.local/lib/python3.14/site-packages/pip/__init__.py").readText())
    } finally {
      files.deleteRecursively()
    }
  }

  @Test
  fun resolvConfListsEveryServer() {
    assertEquals("nameserver 10.0.2.3\nnameserver 2001:4860:4860::8888\n", resolvConf(listOf("10.0.2.3", "2001:4860:4860::8888")))
  }

  @Test
  fun shellProfilesDefinePipNpmAndNpx() {
    for (rc in listOf(BASHRC, MKSHRC)) {
      for (name in listOf("pip", "npm", "npx")) {
        assertTrue("()", rc.contains("() {"))
      }
    }
  }

  @Test
  fun npmEnvWrapsNodeModulesBinScripts() {
    assertTrue(NPM_ENV.contains("node_modules/.bin"))
  }
}
