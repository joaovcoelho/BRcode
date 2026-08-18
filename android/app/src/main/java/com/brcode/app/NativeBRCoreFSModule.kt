/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import com.brcode.specs.NativeBRCoreFSSpec
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import java.io.File
import java.nio.charset.StandardCharsets

class NativeBRCoreFSModule(reactContext: ReactApplicationContext) :
  NativeBRCoreFSSpec(reactContext), ActivityEventListener {

  private var pendingTree: Promise? = null

  init {
    reactContext.addActivityEventListener(this)
  }

  override fun invalidate() {
    pendingTree?.reject("CANCELLED", "listener teardown")
    pendingTree = null
    reactApplicationContext.removeActivityEventListener(this)
    super.invalidate()
  }

  override fun openDocumentTree(promise: Promise) {
    val activity =
      reactApplicationContext.currentActivity
        ?: run {
          promise.reject("NO_ACTIVITY", "no activity")
          return
        }
    pendingTree?.reject("SUPERSEDED", "superseded")
    pendingTree = promise
    val intent =
      Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
        addFlags(
          Intent.FLAG_GRANT_READ_URI_PERMISSION or
            Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
            Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION,
        )
      }
    activity.startActivityForResult(intent, REQ_TREE)
  }

  override fun onActivityResult(
    activity: Activity,
    requestCode: Int,
    resultCode: Int,
    data: Intent?,
  ) {
    if (requestCode != REQ_TREE) {
      return
    }
    val promise = pendingTree ?: return
    pendingTree = null
    val uri = data?.data
    if (resultCode != Activity.RESULT_OK || uri == null) {
      promise.reject("CANCELLED", "picker cancelled")
      return
    }
    try {
      reactApplicationContext.contentResolver.takePersistableUriPermission(
        uri,
        Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION,
      )
    } catch (err: SecurityException) {
      promise.reject("PERSIST_FAILED", err.message, err)
      return
    }
    promise.resolve(uri.toString())
  }

  override fun onNewIntent(intent: Intent) = Unit

  override fun takePersistablePermission(uri: String) {
    reactApplicationContext.contentResolver.takePersistableUriPermission(
      Uri.parse(uri),
      Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION,
    )
  }

  override fun releasePersistablePermission(uri: String) {
    try {
      reactApplicationContext.contentResolver.releasePersistableUriPermission(
        Uri.parse(uri),
        Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION,
      )
    } catch (_: SecurityException) {
      // already gone
    }
  }

  override fun hasPersistedPermission(uri: String): Boolean {
    val parsed = Uri.parse(uri)
    return reactApplicationContext.contentResolver.persistedUriPermissions.any {
      it.uri == parsed && it.isReadPermission && it.isWritePermission
    }
  }

  override fun getLastTreeUri(): String {
    return prefs().getString(KEY_LAST_TREE, "") ?: ""
  }

  override fun setLastTreeUri(uri: String) {
    prefs().edit().putString(KEY_LAST_TREE, uri).apply()
  }

  override fun clearLastTreeUri() {
    prefs().edit().remove(KEY_LAST_TREE).apply()
  }

  private fun prefs() =
    reactApplicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  override fun listChildren(treeUri: String, dirUri: String, promise: Promise) {
    try {
      posixOf(dirUri)?.let { dir ->
        val rows = Arguments.createArray()
        dir.listFiles()?.forEach { child ->
          rows.pushMap(childMap(child.name, "file://${child.absolutePath}", child.isDirectory))
        }
        promise.resolve(rows)
        return
      }
      val tree = Uri.parse(treeUri)
      val dir = Uri.parse(dirUri)
      if (!isUnderTree(tree, dir)) {
        throw SecurityException("foreign uri")
      }
      val dirId = documentIdOf(dir) ?: throw SecurityException("foreign uri")
      val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(tree, dirId)
      val rows = Arguments.createArray()
      val cursor =
        reactApplicationContext.contentResolver.query(
          childrenUri,
          arrayOf(
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
          ),
          null,
          null,
          null,
        ) ?: throw SecurityException("unreadable")
      cursor.use {
        val idIdx = it.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_DOCUMENT_ID)
        val nameIdx = it.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
        val mimeIdx = it.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_MIME_TYPE)
        while (it.moveToNext()) {
          val id = it.getString(idIdx)
          val mime = it.getString(mimeIdx)
          val row = Arguments.createMap()
          row.putString("name", it.getString(nameIdx) ?: "")
          row.putString("uri", DocumentsContract.buildDocumentUriUsingTree(tree, id).toString())
          row.putBoolean("isDirectory", mime == DocumentsContract.Document.MIME_TYPE_DIR)
          rows.pushMap(row)
        }
      }
      promise.resolve(rows)
    } catch (err: Exception) {
      promise.reject("LIST_FAILED", err.message, err)
    }
  }

  override fun readFile(treeUri: String, fileUri: String, promise: Promise) {
    try {
      posixOf(fileUri)?.let { file ->
        val bytes = file.readBytes()
        if (bytes.size > MAX_BYTES) {
          promise.reject("OVERSIZE", "file larger than 2 MiB")
          return
        }
        val decoded = String(bytes, StandardCharsets.UTF_8)
        if (!bytes.contentEquals(decoded.toByteArray(StandardCharsets.UTF_8))) {
          promise.reject("BINARY", "non-utf8")
          return
        }
        promise.resolve(decoded)
        return
      }
      val uri = requireTreeDoc(treeUri, fileUri)
      val stream =
        reactApplicationContext.contentResolver.openInputStream(uri)
          ?: run {
            promise.reject("READ_FAILED", "unopenable")
            return
          }
      stream.use { input ->
        val bytes = input.readBytes()
        if (bytes.size > MAX_BYTES) {
          promise.reject("OVERSIZE", "file larger than 2 MiB")
          return
        }
        val decoded = String(bytes, StandardCharsets.UTF_8)
        if (!bytes.contentEquals(decoded.toByteArray(StandardCharsets.UTF_8))) {
          promise.reject("BINARY", "non-utf8")
          return
        }
        promise.resolve(decoded)
      }
    } catch (err: Exception) {
      promise.reject("READ_FAILED", err.message, err)
    }
  }

  override fun writeFile(treeUri: String, fileUri: String, contents: String, promise: Promise) {
    try {
      posixOf(fileUri)?.let { file ->
        file.parentFile?.mkdirs()
        file.writeText(contents, StandardCharsets.UTF_8)
        promise.resolve(null)
        return
      }
      val uri = requireTreeDoc(treeUri, fileUri)
      val stream =
        reactApplicationContext.contentResolver.openOutputStream(uri, "wt")
          ?: run {
            promise.reject("WRITE_FAILED", "unopenable")
            return
          }
      stream.use { output ->
        output.write(contents.toByteArray(StandardCharsets.UTF_8))
        output.flush()
      }
      promise.resolve(null)
    } catch (err: Exception) {
      promise.reject("WRITE_FAILED", err.message, err)
    }
  }

  override fun createFile(treeUri: String, dirUri: String, name: String, promise: Promise) {
    try {
      posixOf(dirUri)?.let { dir ->
        val created = File(dir, name)
        dir.mkdirs()
        if (!created.exists() && !created.createNewFile()) {
          throw IllegalStateException("create failed")
        }
        promise.resolve(childMap(name, "file://${created.absolutePath}", false))
        return
      }
      val created =
        DocumentsContract.createDocument(
          reactApplicationContext.contentResolver,
          requireTreeDoc(treeUri, dirUri),
          "application/octet-stream",
          name,
        ) ?: throw IllegalStateException("create failed")
      promise.resolve(childMap(displayNameOf(created) ?: name, created.toString(), false))
    } catch (err: Exception) {
      promise.reject("CREATE_FAILED", err.message, err)
    }
  }

  override fun createDirectory(treeUri: String, dirUri: String, name: String, promise: Promise) {
    try {
      posixOf(dirUri)?.let { dir ->
        val created = File(dir, name)
        if (!created.mkdirs() && !created.isDirectory) {
          throw IllegalStateException("create dir failed")
        }
        promise.resolve(childMap(name, "file://${created.absolutePath}", true))
        return
      }
      val created =
        DocumentsContract.createDocument(
          reactApplicationContext.contentResolver,
          requireTreeDoc(treeUri, dirUri),
          DocumentsContract.Document.MIME_TYPE_DIR,
          name,
        ) ?: throw IllegalStateException("create dir failed")
      promise.resolve(childMap(displayNameOf(created) ?: name, created.toString(), true))
    } catch (err: Exception) {
      promise.reject("CREATE_FAILED", err.message, err)
    }
  }

  override fun renameEntry(treeUri: String, uri: String, newName: String, promise: Promise) {
    try {
      val renamed =
        DocumentsContract.renameDocument(
          reactApplicationContext.contentResolver,
          requireTreeDoc(treeUri, uri),
          newName,
        ) ?: throw IllegalStateException("rename failed")
      promise.resolve(renamed.toString())
    } catch (err: Exception) {
      promise.reject("RENAME_FAILED", err.message, err)
    }
  }

  override fun deleteEntry(treeUri: String, uri: String, promise: Promise) {
    try {
      posixOf(uri)?.let { file ->
        if (!file.deleteRecursively()) {
          throw IllegalStateException("delete failed")
        }
        promise.resolve(null)
        return
      }
      val ok =
        DocumentsContract.deleteDocument(
          reactApplicationContext.contentResolver,
          requireTreeDoc(treeUri, uri),
        )
      if (!ok) {
        throw IllegalStateException("delete failed")
      }
      promise.resolve(null)
    } catch (err: Exception) {
      promise.reject("DELETE_FAILED", err.message, err)
    }
  }

  override fun copyFile(
    treeUri: String,
    fileUri: String,
    destDirUri: String,
    newName: String,
    promise: Promise,
  ) {
    try {
      val bytes =
        reactApplicationContext.contentResolver.openInputStream(requireTreeDoc(treeUri, fileUri))
          ?.use { it.readBytes() } ?: throw IllegalStateException("unopenable")
      if (bytes.size > MAX_BYTES) {
        promise.reject("OVERSIZE", "file larger than 2 MiB")
        return
      }
      val created =
        DocumentsContract.createDocument(
          reactApplicationContext.contentResolver,
          requireTreeDoc(treeUri, destDirUri),
          "application/octet-stream",
          newName,
        ) ?: throw IllegalStateException("copy failed")
      reactApplicationContext.contentResolver.openOutputStream(created, "wt")?.use { out ->
        out.write(bytes)
        out.flush()
      } ?: throw IllegalStateException("unopenable")
      promise.resolve(childMap(displayNameOf(created) ?: newName, created.toString(), false))
    } catch (err: Exception) {
      promise.reject("COPY_FAILED", err.message, err)
    }
  }

  override fun runCommand(command: String, promise: Promise) {
    if (command.isBlank()) {
      promise.reject("EMPTY", "empty command")
      return
    }
    Thread {
      try {
        val proc =
          ProcessBuilder("sh", "-c", command)
            .directory(reactApplicationContext.filesDir)
            .start()
        val done = proc.waitFor(8, java.util.concurrent.TimeUnit.SECONDS)
        if (!done) {
          proc.destroyForcibly()
          promise.reject("TIMEOUT", "command timed out")
          return@Thread
        }
        val stdout = proc.inputStream.bufferedReader().readText()
        val stderr = proc.errorStream.bufferedReader().readText()
        val row = Arguments.createMap()
        row.putString("stdout", stdout)
        row.putString("stderr", stderr)
        row.putInt("exitCode", proc.exitValue())
        promise.resolve(row)
      } catch (err: Exception) {
        promise.reject("EXEC_FAILED", err.message, err)
      }
    }.start()
  }

  override fun posixRoot(): String {
    return reactApplicationContext.filesDir?.absolutePath ?: ""
  }

  override fun mirrorSync(promise: Promise) {
    promise.resolve(null)
  }

  private fun posixOf(uri: String): File? {
    val path =
      when {
        uri.startsWith("file://") -> uri.removePrefix("file://")
        uri.startsWith("/") -> uri
        else -> return null
      }
    val root = reactApplicationContext.filesDir?.canonicalFile ?: return null
    val file = File(path).canonicalFile
    if (file != root && !file.path.startsWith("${root.path}/")) {
      throw SecurityException("foreign uri")
    }
    return file
  }

  private fun childMap(name: String, uri: String, isDir: Boolean) =
    Arguments.createMap().apply {
      putString("name", name)
      putString("uri", uri)
      putBoolean("isDirectory", isDir)
    }

  private fun displayNameOf(uri: Uri): String? {
    val cursor =
      reactApplicationContext.contentResolver.query(
        uri,
        arrayOf(DocumentsContract.Document.COLUMN_DISPLAY_NAME),
        null,
        null,
        null,
      ) ?: return null
    cursor.use {
      return if (it.moveToFirst()) it.getString(0) else null
    }
  }

  private fun requireTreeDoc(treeUri: String, docUri: String): Uri {
    val tree = Uri.parse(treeUri)
    val doc = Uri.parse(docUri)
    if (!isUnderTree(tree, doc)) {
      throw SecurityException("foreign uri")
    }
    val docId = documentIdOf(doc) ?: throw SecurityException("foreign uri")
    return DocumentsContract.buildDocumentUriUsingTree(tree, docId)
  }

  companion object {
    const val NAME = NativeBRCoreFSSpec.NAME
    private const val REQ_TREE = 41931
    private const val MAX_BYTES = 2 * 1024 * 1024
    private const val PREFS = "brcode"
    private const val KEY_LAST_TREE = "last_tree_uri"

    fun treeIdOf(uri: Uri): String? {
      val segs = uri.pathSegments
      return if (segs.size >= 2 && segs[0] == "tree") segs[1] else null
    }

    fun documentIdOf(uri: Uri): String? {
      val segs = uri.pathSegments
      val docAt = segs.indexOf("document")
      if (docAt >= 0 && docAt + 1 < segs.size) {
        return segs[docAt + 1]
      }
      if (segs.size >= 2 && segs[0] == "tree") {
        return segs[1]
      }
      return null
    }

    fun isUnderTree(tree: Uri, doc: Uri): Boolean {
      if (tree.authority != doc.authority) {
        return false
      }
      val treeId = treeIdOf(tree) ?: return false
      val docId = documentIdOf(doc) ?: return false
      return docId == treeId || docId.startsWith("$treeId/")
    }
  }
}
