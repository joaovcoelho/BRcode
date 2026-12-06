/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import com.termux.terminal.TerminalEmulator
import com.termux.terminal.TerminalOutput
import org.junit.Assert.assertEquals
import org.junit.Test

class TerminalEmulatorTest {
  private val replies = StringBuilder()

  private val output =
    object : TerminalOutput() {
      override fun write(data: ByteArray, offset: Int, count: Int) {
        replies.append(String(data, offset, count, Charsets.UTF_8))
      }

      override fun titleChanged(oldTitle: String?, newTitle: String?) {}

      override fun onCopyTextToClipboard(text: String?) {}

      override fun onPasteTextFromClipboard() {}

      override fun onBell() {}

      override fun onColorsChanged() {}
    }

  private fun emulator() = TerminalEmulator(output, 20, 5, 0, 0, 100, null)

  private fun TerminalEmulator.feed(text: String) {
    val bytes = text.toByteArray(Charsets.UTF_8)
    append(bytes, bytes.size)
  }

  private fun TerminalEmulator.row(y: Int) = screen.getSelectedText(0, y, mColumns - 1, y).trimEnd()

  @Test
  fun cursorAddressingAndAltScreenRender() {
    val emu = emulator()
    emu.feed("prompt $ ")
    // What vi/htop do: alternate screen, clear, absolute cursor moves.
    emu.feed("\u001b[?1049h\u001b[2J\u001b[3;5Hhi\u001b[1;1Htop")
    assertEquals("top", emu.row(0))
    assertEquals("    hi", emu.row(2))
    emu.feed("\u001b[?1049l")
    assertEquals("prompt $", emu.row(0))
  }

  @Test
  fun commandEndMarkerIsInvisibleOnScreen() {
    val emu = emulator()
    emu.feed("ls\r\n\u001b]633;D\u0007dir \$ ")
    assertEquals("dir \$", emu.row(1))
  }

  @Test
  fun deviceStatusReportRepliesToTheShell() {
    val emu = emulator()
    emu.feed("ab\u001b[6n")
    assertEquals("\u001b[1;3R", replies.toString())
  }

  @Test
  fun scannerCountsMarkersSplitAcrossReads() {
    val stream = "a\u001b]633;D\u0007b\u001b]633;D\u001b\\c\u001b]633;A\u0007".toByteArray()
    for (cut in 0..stream.size) {
      val scanner = CommandEndScanner()
      val hits =
        scanner.scan(stream.copyOfRange(0, cut), cut) +
          scanner.scan(stream.copyOfRange(cut, stream.size), stream.size - cut)
      assertEquals("cut=$cut", 2, hits)
    }
  }

  @Test
  fun browserRequestIsInvisibleOnScreen() {
    val emu = emulator()
    emu.feed("a\u001b]7777;open;https://x.test/p?c=1\u0007b")
    assertEquals("ab", emu.row(0))
  }

  @Test
  fun browserScannerFindsRequestsSplitAcrossReads() {
    val stream = "a\u001b]7777;open;https://x.test/p?c=1\u0007b\u001b]7777;open;http://y.test\u0007\u001b]633;D\u0007\u001b]7777;open;cut"
    for (cut in 0..stream.length) {
      val scanner = BrowserLinkScanner()
      val urls = scanner.scan(stream.substring(0, cut)) + scanner.scan(stream.substring(cut))
      assertEquals("cut=$cut", listOf("https://x.test/p?c=1", "http://y.test"), urls)
    }
  }
}
