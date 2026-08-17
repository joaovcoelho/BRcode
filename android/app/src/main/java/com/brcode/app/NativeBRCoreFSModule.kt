/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import androidx.documentfile.provider.DocumentFile
import com.brcode.specs.NativeBRCoreFSSpec
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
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

  override fun listChildren(treeUri: String, dirUri: String, promise: Promise) {
    try {
      val dir = requireChild(treeUri, dirUri)
      val rows = Arguments.createArray()
      dir.listFiles().forEach { child ->
        val row = Arguments.createMap()
        row.putString("name", child.name ?: "")
        row.putString("uri", child.uri.toString())
        row.putBoolean("isDirectory", child.isDirectory)
        rows.pushMap(row)
      }
      promise.resolve(rows)
    } catch (err: Exception) {
      promise.reject("LIST_FAILED", err.message, err)
    }
  }

  override fun readFile(treeUri: String, fileUri: String, promise: Promise) {
    try {
      val file = requireChild(treeUri, fileUri)
      if (file.length() > MAX_BYTES) {
        promise.reject("OVERSIZE", "file larger than 2 MiB")
        return
      }
      val stream =
        reactApplicationContext.contentResolver.openInputStream(file.uri)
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
      val file = requireChild(treeUri, fileUri)
      val stream =
        reactApplicationContext.contentResolver.openOutputStream(file.uri, "wt")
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

  private fun requireChild(treeUri: String, docUri: String): DocumentFile {
    val tree = Uri.parse(treeUri)
    val doc = Uri.parse(docUri)
    if (!isUnderTree(tree, doc)) {
      throw SecurityException("foreign uri")
    }
    val treeId = DocumentsContract.getTreeDocumentId(tree)
    val docId = DocumentsContract.getDocumentId(doc)
    if (docId == treeId) {
      return DocumentFile.fromTreeUri(reactApplicationContext, tree)
        ?: throw IllegalStateException("missing tree")
    }
    return DocumentFile.fromSingleUri(reactApplicationContext, doc)
      ?: throw IllegalStateException("missing document")
  }

  companion object {
    const val NAME = NativeBRCoreFSSpec.NAME
    private const val REQ_TREE = 41931
    private const val MAX_BYTES = 2 * 1024 * 1024

    fun isUnderTree(tree: Uri, doc: Uri): Boolean {
      val treeId = DocumentsContract.getTreeDocumentId(tree)
      val docId =
        try {
          DocumentsContract.getDocumentId(doc)
        } catch (_: Exception) {
          return false
        }
      return docId == treeId || docId.startsWith("$treeId/")
    }
  }
}
