/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.net.Uri
import android.util.Log
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import androidx.webkit.ServiceWorkerClientCompat
import androidx.webkit.ServiceWorkerControllerCompat
import androidx.webkit.WebViewFeature
import com.reactnativecommunity.webview.RNCWebViewClient
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileInputStream
import java.util.Collections
import java.util.WeakHashMap

const val RESOURCE_HOST = "file+.vscode-resource.vscode-cdn.net"
const val WEBVIEW_HOST = "localhost"

/** HTML and allowed local roots of each extension webview, registered by NativeBRCoreAppModule. */
object WebviewRegistry {
  class Entry(val html: String, val roots: List<String>)

  private val map = HashMap<String, Entry>()

  fun put(handle: String, entry: Entry) = synchronized(map) { map[handle] = entry }

  fun remove(handle: String) = synchronized(map) { map.remove(handle) }

  fun get(handle: String): Entry? = synchronized(map) { map[handle] }
}

/**
 * The canonical file for [path] only if it is a file under one of [roots], and that root is under [filesDir].
 * Canonical paths, so a symlink that points outside is refused.
 */
fun resolveResource(path: String?, roots: List<String>, filesDir: String): File? {
  if (path == null) return null
  val file = File(path).canonicalFile
  if (!file.isFile) return null
  val base = File(filesDir).canonicalPath + "/"
  if (file.path.startsWith("${base}user/")) return null
  for (r in roots) {
    val root = File(r).canonicalPath
    if (root.startsWith(base) && file.path.startsWith("$root/")) return file
  }
  return null
}

private var swBlocked = false

/** Service workers would run outside the per-webview checks, so every request they make gets 403. */
@Synchronized
fun installServiceWorkerBlock() {
  if (swBlocked || !WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_BASIC_USAGE)) return
  swBlocked = true
  ServiceWorkerControllerCompat.getInstance().setServiceWorkerClient(
    object : ServiceWorkerClientCompat() {
      override fun shouldInterceptRequest(request: WebResourceRequest): WebResourceResponse? = forbidden()
    },
  )
}

private fun forbidden() =
  WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", emptyMap(), ByteArrayInputStream(ByteArray(0)))

// Loopback is open, as in VS Code: extensions serve their UI from a local server (Antigravity's agy).
private const val LOOPBACK = "http://127.0.0.1:* http://localhost:*"
private const val WEBVIEW_CSP =
  "connect-src https://*.vscode-cdn.net $LOOPBACK ws://127.0.0.1:* ws://localhost:*; " +
    "frame-src https://*.vscode-cdn.net $LOOPBACK; worker-src https://*.vscode-cdn.net"

/** The extension host can already reach these; the webview gets nothing new. */
internal fun isLoopback(host: String) = host == "127.0.0.1" || host == "localhost"

/** WebViewClient for every react-native-webview WebView: serves vscode-resource URLs from extension files. */
class BrcodeWebViewClient : RNCWebViewClient() {
  // View to the extension webview handle it loaded; absent for other WebViews (Monaco, legacy ExtWebView).
  private val handles = Collections.synchronizedMap(WeakHashMap<WebView, String>())

  override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
    // The authority arrives percent-encoded (file%2B.vscode-resource...), so compare it decoded.
    val host = Uri.decode(request.url.host ?: "")
    // Only the default port is ours; localhost:PORT is a real local server.
    val ours = host == WEBVIEW_HOST && request.url.port == -1 && request.url.scheme == "http"
    if (ours && request.isForMainFrame) {
      val seg = request.url.pathSegments
      val entry = if (seg.size == 2 && seg[1] == "index.html") WebviewRegistry.get(seg[0]) else null
      if (entry == null) return notFound()
      handles[view] = seg[0]
      return WebResourceResponse(
        "text/html",
        "utf-8",
        200,
        "OK",
        mapOf("Content-Security-Policy" to WEBVIEW_CSP),
        ByteArrayInputStream(entry.html.toByteArray(Charsets.UTF_8)),
      )
    }
    val handle = handles[view]
    if (handle == null) {
      if (host != RESOURCE_HOST) return super.shouldInterceptRequest(view, request)
      // ponytail: roots are all of filesDir/extensions for non-extension webviews; they have no localResourceRoots.
      val root = view.context.filesDir.canonicalPath + "/extensions/"
      val file = request.url.path?.let { File(it).canonicalFile }
      if (file == null || !file.isFile || !file.path.startsWith(root)) {
        Log.w("BRWebView", "refused ${request.url.path}")
        return notFound()
      }
      return serve(file)
    }
    if (ours) return notFound()
    if (isLoopback(host)) return super.shouldInterceptRequest(view, request)
    if (host != RESOURCE_HOST) {
      Log.w("BRWebView", "blocked $host")
      return forbidden()
    }
    val roots = WebviewRegistry.get(handle)?.roots ?: emptyList()
    val file = resolveResource(request.url.path, roots, view.context.filesDir.path)
    if (file == null) {
      Log.w("BRWebView", "refused ${request.url.path}")
      return notFound()
    }
    return serve(file)
  }

  private fun serve(file: File): WebResourceResponse {
    Log.i("BRWebView", "served ${file.path}")
    return WebResourceResponse(
      mimeOf(file.extension),
      null,
      200,
      "OK",
      mapOf("Access-Control-Allow-Origin" to "*"),
      FileInputStream(file),
    )
  }

  private fun notFound() =
    WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))

  private fun mimeOf(ext: String): String =
    when (ext.lowercase()) {
      "js" -> "application/javascript"
      "css" -> "text/css"
      "html" -> "text/html"
      "svg" -> "image/svg+xml"
      "png" -> "image/png"
      "jpg", "jpeg" -> "image/jpeg"
      "gif" -> "image/gif"
      "webp" -> "image/webp"
      "woff" -> "font/woff"
      "woff2" -> "font/woff2"
      "ttf" -> "font/ttf"
      "json", "map" -> "application/json"
      "wasm" -> "application/wasm"
      else -> "application/octet-stream"
    }
}
