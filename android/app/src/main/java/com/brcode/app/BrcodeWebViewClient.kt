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
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import androidx.webkit.WebViewRenderProcess
import androidx.webkit.WebViewRenderProcessClient
import com.reactnativecommunity.webview.RNCWebViewClient
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileInputStream
import java.io.IOException
import java.io.InputStream
import java.util.Collections
import java.util.WeakHashMap
import org.json.JSONObject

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

private val BYTES_TOKEN = Regex("[0-9a-f]{32}")
private val PAGE_HANDLE = Regex("[A-Za-z0-9_-]+")

/**
 * A large buffer the extension host left for one page (src/sidecar/webviewBytes.ts), for the request
 * /<handle>/bytes/<token>: only to the view that loaded that handle, only from its own origin, and once, since the
 * file is deleted as it is opened. The path is built from a handle and a token of known shapes only.
 */
fun takePageBytes(filesDir: String, viewHandle: String?, path: List<String>, origin: String?): InputStream? {
  if (path.size != 3 || path[1] != "bytes" || path[0] != viewHandle) return null
  if (origin != null && origin != "http://$WEBVIEW_HOST") return null
  val (handle, _, token) = path
  if (!PAGE_HANDLE.matches(handle) || !BYTES_TOKEN.matches(token)) return null
  val file = File(filesDir, "eh/page-bytes/$handle/$token")
  val stream = try { FileInputStream(file) } catch (e: IOException) { return null }
  if (file.delete()) return stream
  stream.close()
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
    "frame-src https://*.vscode-cdn.net $LOOPBACK; worker-src https://*.vscode-cdn.net blob:"

/** The extension host can already reach these; the webview gets nothing new. */
internal fun isLoopback(host: String) = host == "127.0.0.1" || host == "localhost"

/** Servers on the phone itself: a previewed page may reach none, also not one that another app runs. */
internal fun isThisPhone(host: String) =
  isLoopback(host) || host.startsWith("127.") || host == "0.0.0.0" || host == "[::1]" || host.startsWith("[::ffff:7f") || host.endsWith(".localhost")

/** WebViewClient for every react-native-webview WebView: serves vscode-resource URLs from extension files. */
class BrcodeWebViewClient : RNCWebViewClient() {
  // View to the extension webview handle it loaded; absent for other WebViews (Monaco, legacy ExtWebView).
  private val handles = Collections.synchronizedMap(WeakHashMap<WebView, String>())

  // View to the address of the HTML file it previews.
  private val pages = Collections.synchronizedMap(WeakHashMap<WebView, String>())

  // Where a page that opens again was left.
  private val places = Collections.synchronizedMap(WeakHashMap<WebView, Int>())

  /** A previewed page goes nowhere itself. After a tap the app is told, and opens the file or the browser. */
  override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
    val host = pages[view] ?: return super.shouldOverrideUrlLoading(view, request)
    if (request.url.host == host && request.url.path == "/${PreviewPages.get(host)?.file}") return false
    if (request.isForMainFrame && request.hasGesture()) {
      super.shouldOverrideUrlLoading(view, request)
    } else {
      tell(view, "BRcode: blocked ${request.url}. A previewed page opens nothing without a tap.")
    }
    return true
  }

  override fun onPageFinished(view: WebView, url: String?) {
    super.onPageFinished(view, url)
    val host = pages[view] ?: return
    places.remove(view)?.let { place -> view.post { view.scrollTo(0, place) } }
    view.setOnScrollChangeListener { _, _, y, _, _ -> PreviewPages.places[host] = y }
  }

  /** An endless loop in one page stops every page, the editor too: they share a process. It ends, and the editor starts again. */
  fun endWhenStuck(view: WebView) {
    if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_VIEW_RENDERER_CLIENT_BASIC_USAGE)) return
    WebViewCompat.setWebViewRenderProcessClient(
      view,
      object : WebViewRenderProcessClient() {
        override fun onRenderProcessUnresponsive(view: WebView, renderer: WebViewRenderProcess?) {
          if (!PreviewPages.mayBeStuck()) return
          Log.w("BRWebView", "a previewed page is stuck: its process ends")
          renderer?.terminate()
        }

        override fun onRenderProcessResponsive(view: WebView, renderer: WebViewRenderProcess?) {}
      },
    )
  }

  private fun tell(view: WebView, message: String) {
    view.post { view.evaluateJavascript("console.error(${JSONObject.quote(message)})", null) }
  }

  private fun servePage(view: WebView, host: String, request: WebResourceRequest): WebResourceResponse? {
    val page = PreviewPages.get(host) ?: return notFound()
    val url = request.url
    if (url.host != host) {
      if (url.scheme == "https" && !request.isForMainFrame && !isThisPhone(url.host ?: "")) return null
      return refuse(view, url.toString(), PAGE_REFUSAL)
    }
    val path = url.path ?: "/"
    if (path == "/${page.file}") {
      page.used += File(page.root, page.file).path
      return WebResourceResponse("text/html", "utf-8", 200, "OK", pageHeaders(page.scripts), ByteArrayInputStream(page.html.toByteArray(Charsets.UTF_8)))
    }
    return when (val found = pageFile(page.root, path)) {
      is PageFile.Refused -> refuse(view, path.trimStart('/'), found.reason)
      is PageFile.Missing -> {
        page.used += found.file.path
        notFound()
      }
      is PageFile.Found -> {
        page.used += found.file.path
        val type = mimeOf(found.file.extension)
        WebResourceResponse(type, if (type.startsWith("text/") || type.endsWith("json") || type.endsWith("javascript")) "utf-8" else null, 200, "OK", pageHeaders(page.scripts && !isDocument(type)), FileInputStream(found.file))
      }
    }
  }

  private fun refuse(view: WebView, what: String, reason: String): WebResourceResponse {
    tell(view, "BRcode: blocked $what. $reason")
    return WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", emptyMap(), ByteArrayInputStream("Forbidden. $reason".toByteArray()))
  }

  override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
    val asked = request.url.host ?: ""
    if (request.isForMainFrame && asked.endsWith(PreviewPages.SUFFIX) && pages.put(view, asked) == null) {
      PreviewPages.places[asked]?.let { places[view] = it }
      // Else a script could start a download, which asks for storage access.
      view.post { view.setDownloadListener(null) }
    }
    pages[view]?.let { return servePage(view, it, request) }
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
    if (ours && request.url.pathSegments.getOrNull(1) == "bytes") {
      val bytes = takePageBytes(view.context.filesDir.path, handle, request.url.pathSegments, request.requestHeaders["Origin"]) ?: return forbidden()
      return WebResourceResponse("application/octet-stream", null, 200, "OK", mapOf("Cache-Control" to "no-store"), bytes)
    }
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
      "mjs" -> "application/javascript"
      "htm" -> "text/html"
      "txt", "md", "csv" -> "text/plain"
      "xml" -> "application/xml"
      "ico" -> "image/x-icon"
      "avif" -> "image/avif"
      "mp4" -> "video/mp4"
      "webm" -> "video/webm"
      "mp3" -> "audio/mpeg"
      "wasm" -> "application/wasm"
      else -> "application/octet-stream"
    }
}
