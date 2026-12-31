/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.database.Cursor
import android.net.Uri
import android.provider.DocumentsContract
import android.system.Os
import android.system.OsConstants
import android.webkit.MimeTypeMap
import com.brcode.specs.NativeBRCoreFSSpec
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap
import java.io.File
import java.io.FileInputStream
import java.io.FileNotFoundException
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

class NativeBRCoreFSModule(reactContext: ReactApplicationContext) :
  NativeBRCoreFSSpec(reactContext), ActivityEventListener {

  private var pendingTree: Promise? = null
  private var pendingDoc: Pair<Promise, String>? = null
  // A few at once: a replace copies files side by side. The app queues whole mirror runs itself.
  private val mirrorIo = Executors.newFixedThreadPool(4)
  // KTD21: hot-exit backups must not queue behind a long mirror sync.
  private val posixIo = Executors.newSingleThreadExecutor()

  init {
    reactContext.addActivityEventListener(this)
  }

  override fun invalidate() {
    pendingTree?.reject("CANCELLED", "listener teardown")
    pendingTree = null
    pendingDoc?.first?.reject("CANCELLED", "listener teardown")
    pendingDoc = null
    reactApplicationContext.removeActivityEventListener(this)
    mirrorIo.shutdown()
    posixIo.shutdown()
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

  override fun pickDocument(destDir: String, promise: Promise) {
    val activity =
      reactApplicationContext.currentActivity
        ?: run {
          promise.reject("NO_ACTIVITY", "no activity")
          return
        }
    pendingDoc?.first?.reject("SUPERSEDED", "superseded")
    pendingDoc = promise to destDir
    val intent =
      Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE)
        type = "*/*"
      }
    activity.startActivityForResult(intent, REQ_DOC)
  }

  private fun onPickedDocument(resultCode: Int, data: Intent?) {
    val (promise, destDir) = pendingDoc ?: return
    pendingDoc = null
    val uri = data?.data
    if (resultCode != Activity.RESULT_OK || uri == null) {
      promise.reject("CANCELLED", "picker cancelled")
      return
    }
    posixIo.execute {
      try {
        val name = (displayNameOf(uri) ?: "picked").replace(Regex("[^\\w.-]"), "_")
        val out = File(destDir, ".picked-$name")
        out.parentFile?.mkdirs()
        reactApplicationContext.contentResolver.openInputStream(uri).use { input ->
          if (input == null) throw IOException("cannot open $uri")
          FileOutputStream(out).use { input.copyTo(it, COPY_BUF) }
        }
        promise.resolve(out.absolutePath)
      } catch (err: Exception) {
        promise.reject("EIO", err.message, err)
      }
    }
  }

  override fun onActivityResult(
    activity: Activity,
    requestCode: Int,
    resultCode: Int,
    data: Intent?,
  ) {
    if (requestCode == REQ_DOC) {
      onPickedDocument(resultCode, data)
      return
    }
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
        replaceText(file, contents)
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
      // R13: never report a directory the provider did not make (a 0-byte file instead).
      if (queryColumn(created, DocumentsContract.Document.COLUMN_MIME_TYPE) !=
        DocumentsContract.Document.MIME_TYPE_DIR) {
        DocumentsContract.deleteDocument(reactApplicationContext.contentResolver, created)
        throw IllegalStateException("provider did not create a directory for $name")
      }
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
      posixOf(fileUri)?.let { file ->
        val dir = posixOf(destDirUri) ?: throw SecurityException("destination outside the workspace")
        val dest = file.copyTo(File(dir, newName))
        promise.resolve(childMap(newName, "file://${dest.absolutePath}", false))
        return
      }
      val resolver = reactApplicationContext.contentResolver
      val source = requireTreeDoc(treeUri, fileUri)
      val created =
        DocumentsContract.createDocument(
          resolver,
          requireTreeDoc(treeUri, destDirUri),
          "application/octet-stream",
          newName,
        ) ?: throw IllegalStateException("copy failed")
      // Streamed: folder moves copy files of any size without holding them in memory.
      resolver.openInputStream(source)?.use { input ->
        resolver.openOutputStream(created, "wt")?.use { out -> input.copyTo(out) }
          ?: throw IllegalStateException("unopenable")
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

  // ---- KTD4 mirror primitives -------------------------------------------------------------
  // `root` is a SAF tree URI we hold a persisted grant for, or a POSIX dir under filesDir.
  // `rel` is a '/'-separated path below it; '.', '..' and empty segments are rejected.
  // SAF documents are only ever reached through child queries of the granted tree.

  override fun workspacePosixRoot(treeUri: String): String {
    val id = sha256Hex(treeUri.toByteArray(StandardCharsets.UTF_8).inputStream()).take(16)
    val dir = File(reactApplicationContext.filesDir, "workspaces/$id")
    dir.mkdirs()
    return dir.absolutePath
  }

  override fun mirrorList(root: String, promise: Promise) =
    onMirrorIo(promise, "LIST_FAILED") {
      val entries = Arguments.createArray()
      val errors = Arguments.createArray()
      when (val r = mirrorRoot(root)) {
        is MirrorRoot.Posix -> {
          val kids =
            r.dir.takeIf { it.isDirectory }?.listFiles()
              ?: throw IOException("workspace folder missing or unlistable")
          walkPosix(kids, "", entries, errors)
        }
        is MirrorRoot.Saf -> walkSaf(r, r.rootId, "", entries, errors)
      }
      promise.resolve(
        Arguments.createMap().apply {
          putArray("entries", entries)
          putArray("errors", errors)
        },
      )
    }

  override fun mirrorStat(root: String, rel: String, promise: Promise) =
    onMirrorIo(promise, "STAT_FAILED") { promise.resolve(statOf(mirrorRoot(root), rel)) }

  override fun mirrorSha256(root: String, rel: String, promise: Promise) =
    onMirrorIo(promise, "HASH_FAILED") {
      promise.resolve(sha256Hex(openMirrorInput(mirrorRoot(root), rel)))
    }

  override fun mirrorCopy(
    srcRoot: String,
    srcRel: String,
    destRoot: String,
    destRel: String,
    promise: Promise,
  ) =
    onMirrorIo(promise, "COPY_FAILED") {
      val src = mirrorRoot(srcRoot)
      val dest = mirrorRoot(destRoot)
      openMirrorInput(src, srcRel).use { input ->
        when (dest) {
          is MirrorRoot.Posix -> {
            val target = posixChild(dest, destRel)
            if (target.isDirectory) throw IOException("$destRel is a folder")
            target.parentFile?.mkdirs()
            // Temp file outside every workspace root (same filesystem, not the cache GID), then
            // rename: POSIX never holds a partial copy.
            val tmpDir = File(reactApplicationContext.filesDir, "workspaces/.tmp").apply { mkdirs() }
            val tmp = File.createTempFile("mirror", ".tmp", tmpDir)
            try {
              FileOutputStream(tmp).use { out ->
                input.copyTo(out, COPY_BUF)
                out.fd.sync()
              }
              if (!tmp.renameTo(target)) throw IOException("rename into $destRel failed")
            } finally {
              tmp.delete()
            }
          }
          is MirrorRoot.Saf -> {
            val segs = segmentsOf(destRel)
            val parentId = ensureSafDir(dest, segs.dropLast(1))
            val name = segs.last()
            val existing = safChildren(dest, parentId).firstOrNull { it.name == name }
            if (existing?.isDir == true) throw IOException("$destRel is a folder")
            val id = existing?.id ?: createSafDoc(dest, parentId, mimeOf(name), name)
            val uri = DocumentsContract.buildDocumentUriUsingTree(dest.tree, id)
            // ponytail: in-place "wt" write. A failed write drops the doc (its old bytes were being
            // replaced anyway; the next sync re-pushes from POSIX), but a process crash mid-stream
            // still leaves a partial SAF file that the next sync reads as an edit (POSIX bytes then
            // survive only as .brcode-conflict). Fix with a temp doc + rename; ExternalStorageProvider
            // never renames over an existing name, so that needs delete-then-rename and temp-name
            // exclusion in walkSaf.
            var touched = existing == null
            try {
              val out =
                reactApplicationContext.contentResolver.openOutputStream(uri, "wt")
                  ?: throw IOException("unwritable: $destRel")
              touched = true
              out.use { input.copyTo(it, COPY_BUF) }
            } catch (err: Exception) {
              // Untouched (open failed) existing docs keep their bytes; anything we created or truncated goes.
              if (touched) runCatching { DocumentsContract.deleteDocument(reactApplicationContext.contentResolver, uri) }
              throw err
            }
          }
        }
      }
      promise.resolve(statOf(dest, destRel) ?: throw IOException("missing after copy: $destRel"))
    }

  override fun mirrorRemove(root: String, rel: String, promise: Promise) =
    onMirrorIo(promise, "DELETE_FAILED") {
      when (val r = mirrorRoot(root)) {
        is MirrorRoot.Posix -> {
          val f = posixChild(r, rel)
          if (f.exists() || isSymlink(f)) {
            if (f.isDirectory && !f.list().isNullOrEmpty()) throw IOException("NOT_EMPTY $rel")
            if (!f.delete()) throw IOException("delete failed: $rel")
          }
        }
        is MirrorRoot.Saf -> {
          val doc = findSafDoc(r, rel)
          if (doc != null) {
            if (doc.isDir && safChildren(r, doc.id).isNotEmpty()) throw IOException("NOT_EMPTY $rel")
            val uri = DocumentsContract.buildDocumentUriUsingTree(r.tree, doc.id)
            if (!DocumentsContract.deleteDocument(reactApplicationContext.contentResolver, uri)) {
              throw IOException("delete failed: $rel")
            }
          }
        }
      }
      promise.resolve(null)
    }

  override fun mirrorMkdir(root: String, rel: String, promise: Promise) =
    onMirrorIo(promise, "MKDIR_FAILED") {
      when (val r = mirrorRoot(root)) {
        is MirrorRoot.Posix -> {
          val dir = posixChild(r, rel)
          if (!dir.mkdirs() && !dir.isDirectory) throw IOException("mkdir failed: $rel")
        }
        is MirrorRoot.Saf -> ensureSafDir(r, segmentsOf(rel))
      }
      promise.resolve(null)
    }

  override fun posixReadText(path: String, promise: Promise) =
    onIo(posixIo, promise, "READ_FAILED") {
      val f = posixOf(path, allowUserData = true) ?: throw SecurityException("not a posix path")
      promise.resolve(if (f.isFile) f.readText(StandardCharsets.UTF_8) else null)
    }

  override fun posixWriteTextAtomic(path: String, text: String, promise: Promise) =
    onIo(posixIo, promise, "WRITE_FAILED") {
      val f = posixOf(path, allowUserData = true) ?: throw SecurityException("not a posix path")
      f.parentFile?.mkdirs()
      val tmp = File("${f.path}.tmp")
      FileOutputStream(tmp).use { out ->
        out.write(text.toByteArray(StandardCharsets.UTF_8))
        out.fd.sync()
      }
      if (!tmp.renameTo(f)) {
        tmp.delete()
        throw IOException("rename failed: $path")
      }
      promise.resolve(null)
    }

  private sealed class MirrorRoot {
    class Posix(val dir: File) : MirrorRoot()

    class Saf(val tree: Uri, val rootId: String) : MirrorRoot()
  }

  private data class SafDoc(
    val id: String,
    val name: String,
    val isDir: Boolean,
    val size: Long,
    val mtime: Long,
  )

  private fun onMirrorIo(promise: Promise, code: String, block: () -> Unit) =
    onIo(mirrorIo, promise, code, block)

  private fun onIo(io: ExecutorService, promise: Promise, code: String, block: () -> Unit) {
    io.execute {
      try {
        block()
      } catch (err: Exception) {
        promise.reject(code, err.message ?: err.javaClass.simpleName, err)
      }
    }
  }

  private fun mirrorRoot(root: String): MirrorRoot {
    posixOf(root)?.let { return MirrorRoot.Posix(it) }
    val tree = Uri.parse(root)
    if (treeIdOf(tree) == null || !hasPersistedPermission(root)) {
      throw SecurityException("no persisted grant for tree")
    }
    return MirrorRoot.Saf(tree, DocumentsContract.getTreeDocumentId(tree))
  }

  private fun segmentsOf(rel: String): List<String> {
    val segs = rel.split('/')
    if (rel.isEmpty() || segs.any { it.isEmpty() || it == "." || it == ".." }) {
      throw SecurityException("bad path: $rel")
    }
    return segs
  }

  private fun posixChild(r: MirrorRoot.Posix, rel: String): File {
    segmentsOf(rel)
    val root = r.dir.canonicalFile
    val file = File(r.dir, rel)
    val canon = file.canonicalFile
    if (!canon.path.startsWith("${root.path}/")) throw SecurityException("foreign path: $rel")
    return file
  }

  private fun isSymlink(f: File): Boolean =
    try {
      OsConstants.S_ISLNK(Os.lstat(f.path).st_mode)
    } catch (_: Exception) {
      false
    }

  private fun mirrorEntry(rel: String, size: Long, mtime: Long, isDir: Boolean): WritableMap =
    Arguments.createMap().apply {
      putString("path", rel)
      putDouble("size", size.toDouble())
      putDouble("mtime", mtime.toDouble())
      putBoolean("isDir", isDir)
    }

  private fun mirrorError(rel: String, reason: String?): WritableMap =
    Arguments.createMap().apply {
      putString("path", rel)
      putString("reason", reason ?: "unlistable")
    }

  private fun walkPosix(kids: Array<File>, prefix: String, out: WritableArray, errs: WritableArray) {
    for (kid in kids) {
      val rel = if (prefix.isEmpty()) kid.name else "$prefix/${kid.name}"
      when {
        rel == MIRROR_EXCLUDED -> Unit
        // Reported, never followed: everything under it stays "unknown", so nothing is deleted.
        isSymlink(kid) -> errs.pushMap(mirrorError(rel, "symlink is not mirrored"))
        kid.isDirectory -> {
          out.pushMap(mirrorEntry(rel, 0, kid.lastModified(), true))
          val sub = kid.listFiles()
          if (sub == null) errs.pushMap(mirrorError(rel, "unlistable")) else walkPosix(sub, rel, out, errs)
        }
        else -> out.pushMap(mirrorEntry(rel, kid.length(), kid.lastModified(), false))
      }
    }
  }

  private fun walkSaf(
    r: MirrorRoot.Saf,
    parentId: String,
    prefix: String,
    out: WritableArray,
    errs: WritableArray,
  ) {
    val kids =
      try {
        safChildren(r, parentId)
      } catch (err: Exception) {
        if (prefix.isEmpty()) throw err
        errs.pushMap(mirrorError(prefix, err.message))
        return
      }
    for (doc in kids) {
      val rel = if (prefix.isEmpty()) doc.name else "$prefix/${doc.name}"
      if (rel == MIRROR_EXCLUDED) continue
      out.pushMap(mirrorEntry(rel, if (doc.isDir) 0 else doc.size, doc.mtime, doc.isDir))
      if (doc.isDir) walkSaf(r, doc.id, rel, out, errs)
    }
  }

  private fun safChildren(r: MirrorRoot.Saf, parentId: String): List<SafDoc> {
    val uri = DocumentsContract.buildChildDocumentsUriUsingTree(r.tree, parentId)
    val cursor =
      reactApplicationContext.contentResolver.query(uri, SAF_COLUMNS, null, null, null)
        ?: throw IOException("unlistable")
    return cursor.use { c ->
      val docs = ArrayList<SafDoc>()
      while (c.moveToNext()) docs.add(safDocOf(c))
      docs
    }
  }

  private fun safDocOf(c: Cursor) =
    SafDoc(
      id = c.getString(0),
      name = c.getString(1) ?: "",
      isDir = c.getString(2) == DocumentsContract.Document.MIME_TYPE_DIR,
      size = if (c.isNull(3)) 0 else c.getLong(3),
      mtime = if (c.isNull(4)) 0 else c.getLong(4),
    )

  private fun findSafDoc(r: MirrorRoot.Saf, rel: String): SafDoc? {
    var parentId = r.rootId
    var found: SafDoc? = null
    for (seg in segmentsOf(rel)) {
      if (found != null && !found.isDir) return null
      found = safChildren(r, parentId).firstOrNull { it.name == seg } ?: return null
      parentId = found.id
    }
    return found
  }

  private fun ensureSafDir(r: MirrorRoot.Saf, segs: List<String>): String {
    var parentId = r.rootId
    for (seg in segs) {
      val existing = safChildren(r, parentId).firstOrNull { it.name == seg }
      parentId =
        when {
          existing == null ->
            createSafDoc(r, parentId, DocumentsContract.Document.MIME_TYPE_DIR, seg)
          existing.isDir -> existing.id
          else -> throw IOException("$seg is a file")
        }
    }
    return parentId
  }

  private fun createSafDoc(r: MirrorRoot.Saf, parentId: String, mime: String, name: String): String {
    val parent = DocumentsContract.buildDocumentUriUsingTree(r.tree, parentId)
    val created =
      DocumentsContract.createDocument(reactApplicationContext.contentResolver, parent, mime, name)
        ?: throw IOException("create failed: $name")
    val actual = displayNameOf(created)
    if (actual != name) {
      // The provider renamed it (collision or MIME extension): never leave a stray file behind.
      DocumentsContract.deleteDocument(reactApplicationContext.contentResolver, created)
      throw IOException("provider renamed $name to $actual")
    }
    return DocumentsContract.getDocumentId(created)
  }

  private fun mimeOf(name: String): String =
    MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase())
      ?: "application/octet-stream"

  private fun statOf(r: MirrorRoot, rel: String): WritableMap? =
    when (r) {
      is MirrorRoot.Posix -> {
        val f = posixChild(r, rel)
        if (!f.exists()) null else mirrorEntry(rel, if (f.isDirectory) 0 else f.length(), f.lastModified(), f.isDirectory)
      }
      is MirrorRoot.Saf -> findSafDoc(r, rel)?.let { mirrorEntry(rel, if (it.isDir) 0 else it.size, it.mtime, it.isDir) }
    }

  private fun openMirrorInput(r: MirrorRoot, rel: String): InputStream =
    when (r) {
      is MirrorRoot.Posix -> {
        val f = posixChild(r, rel)
        if (!f.isFile) throw FileNotFoundException(rel)
        FileInputStream(f)
      }
      is MirrorRoot.Saf -> {
        val doc = findSafDoc(r, rel)?.takeIf { !it.isDir } ?: throw FileNotFoundException(rel)
        reactApplicationContext.contentResolver.openInputStream(
          DocumentsContract.buildDocumentUriUsingTree(r.tree, doc.id),
        ) ?: throw IOException("unreadable: $rel")
      }
    }

  private fun sha256Hex(input: InputStream): String {
    val digest = MessageDigest.getInstance("SHA-256")
    input.use {
      val buf = ByteArray(COPY_BUF)
      while (true) {
        val n = it.read(buf)
        if (n < 0) break
        digest.update(buf, 0, n)
      }
    }
    return digest.digest().joinToString("") { "%02x".format(it) }
  }

  /**
   * A killed app leaves the old bytes or the new ones, never a part: a flushed temp file outside every
   * workspace (same filesystem) takes the file's place in one rename, with its mode.
   */
  private fun replaceText(file: File, contents: String) {
    if (file.exists() && !file.canWrite()) throw IOException("${file.name} is read-only")
    file.parentFile?.mkdirs()
    val tmpDir = File(reactApplicationContext.filesDir, "workspaces/.tmp").apply { mkdirs() }
    val tmp = File.createTempFile("save", ".tmp", tmpDir)
    try {
      FileOutputStream(tmp).use { out ->
        out.write(contents.toByteArray(StandardCharsets.UTF_8))
        out.fd.sync()
      }
      if (file.exists()) Os.chmod(tmp.path, Os.stat(file.path).st_mode and PERMISSION_BITS)
      if (!tmp.renameTo(file)) throw IOException("cannot replace ${file.name}")
    } finally {
      tmp.delete()
    }
  }

  /** filesDir/user holds the user settings; only the app's own configuration I/O (posixReadText, posixWriteTextAtomic) may reach it. */
  private fun posixOf(uri: String, allowUserData: Boolean = false): File? {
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
    val userData = File(root, "user")
    if (!allowUserData && (file == userData || file.path.startsWith("${userData.path}/"))) {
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

  private fun displayNameOf(uri: Uri): String? =
    queryColumn(uri, DocumentsContract.Document.COLUMN_DISPLAY_NAME)

  private fun queryColumn(uri: Uri, column: String): String? {
    val cursor =
      reactApplicationContext.contentResolver.query(uri, arrayOf(column), null, null, null)
        ?: return null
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
    private const val REQ_DOC = 41932
    private const val MAX_BYTES = 2 * 1024 * 1024
    private const val PREFS = "brcode"
    private const val KEY_LAST_TREE = "last_tree_uri"
    private const val MIRROR_EXCLUDED = ".brcode/cache"
    private const val COPY_BUF = 64 * 1024
    private const val PERMISSION_BITS = 4095 // 07777
    private val SAF_COLUMNS =
      arrayOf(
        DocumentsContract.Document.COLUMN_DOCUMENT_ID,
        DocumentsContract.Document.COLUMN_DISPLAY_NAME,
        DocumentsContract.Document.COLUMN_MIME_TYPE,
        DocumentsContract.Document.COLUMN_SIZE,
        DocumentsContract.Document.COLUMN_LAST_MODIFIED,
      )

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
