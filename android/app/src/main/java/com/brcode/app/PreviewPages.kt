/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import java.io.File

/**
 * HTML files of the opened folder shown as pages. Each file has an address of its own, https://<id>.brcode.invalid, that no
 * server can have: what a page saves is its own, and it shares nothing with extension pages.
 */
object PreviewPages {
  const val SUFFIX = ".brcode.invalid"

  /** [root] is the folder, [file] the page below it, [html] its text with unsaved edits, [scripts] the user's yes. */
  class Page(val root: String, val file: String, val html: String, val scripts: Boolean) {
    /** The files this page asked for, also missing ones: the page loads again when one changes. */
    val used: MutableSet<String> = java.util.Collections.synchronizedSet(HashSet())
  }

  /** How far down each page was left, so it opens there again. */
  val places: MutableMap<String, Int> = java.util.Collections.synchronizedMap(HashMap())

  private val map = HashMap<String, Page>()
  @Volatile private var ranUntil = 0L

  fun put(host: String, page: Page) = synchronized(map) {
    map[host]?.let { page.used += it.used }
    map[host] = page
  }

  fun remove(host: String) = synchronized(map) { if (map.remove(host)?.scripts == true) ranUntil = System.currentTimeMillis() }

  /** A page that runs scripts is open, or was until a moment ago: its loop outlives its view. */
  fun mayBeStuck() = synchronized(map) { map.values.any { it.scripts } } || System.currentTimeMillis() - ranUntil < 60_000

  fun get(host: String): Page? = synchronized(map) { map[host] }

  /** Changes when a file that the page uses was written, made or deleted. */
  fun stamp(host: String): String {
    val page = get(host) ?: return ""
    return synchronized(page.used) { page.used.sorted().joinToString("|") { "$it:${File(it).lastModified()}:${File(it).length()}" } }
  }
}

/** The answer to a request of a page for a file of its folder. */
sealed class PageFile {
  class Found(val file: File) : PageFile()

  class Refused(val reason: String) : PageFile()

  class Missing(val file: File) : PageFile()
}

internal const val PAGE_REFUSAL =
  "A previewed page cannot read hidden files, files outside the opened folder or http addresses."

/** Only files under [root], also through links, and none that is hidden: .env and .git hold secrets. */
fun pageFile(root: String, path: String): PageFile {
  val rel = path.trimStart('/')
  if ('\u0000' in rel || rel.split('/').any { it.startsWith(".") }) {
    return PageFile.Refused(PAGE_REFUSAL)
  }
  val base = File(root).canonicalFile
  val file = File(base, rel).canonicalFile
  if (!file.path.startsWith("${base.path}/") || file.path.removePrefix("${base.path}/").split('/').any { it.startsWith(".") }) {
    return PageFile.Refused(PAGE_REFUSAL)
  }
  return if (file.isFile) PageFile.Found(file) else PageFile.Missing(file)
}

/** Files that run their own scripts when a page shows them in a frame. The user said yes to the page, not to them. */
fun isDocument(type: String) = type == "text/html" || type == "image/svg+xml" || type == "application/xml"

/** What a page may load. Scripts, and reading files as data, need the user's yes; styles, pictures and fonts do not. */
fun pageHeaders(scripts: Boolean): Map<String, String> =
  mapOf(
    "Content-Security-Policy" to
      if (scripts) {
        "default-src 'self' https: data: blob: 'unsafe-inline' 'unsafe-eval'; connect-src 'self' https: wss: data: blob:; " +
          "object-src 'none'; form-action 'none'"
      } else {
        "default-src 'none'; style-src 'self' https: 'unsafe-inline'; img-src 'self' https: data:; font-src 'self' https: data:; " +
          "media-src 'self' https:; form-action 'none'"
      },
    "Permissions-Policy" to "camera=(), microphone=(), geolocation=()",
    "Referrer-Policy" to "no-referrer",
    "X-Content-Type-Options" to "nosniff",
    "Cache-Control" to "no-store",
  )
