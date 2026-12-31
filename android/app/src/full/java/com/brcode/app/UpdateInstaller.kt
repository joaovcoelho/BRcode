/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.app.ActivityManager
import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.content.pm.PackageInfo
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactContext
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference

/**
 * full flavor: downloads a BRcode update APK, checks its sha256 and signing certificate, then installs
 * it with PackageInstaller. Must run off the UI thread. The promise settles when the install session
 * ends (UpdateInstallReceiver calls finish). Rejects with BUSY, CHECKSUM, SIGNATURE, PERMISSION, NETWORK,
 * ABORTED or INSTALL_FAILED; messages never carry file content.
 */
object UpdateInstaller {
  private const val MAX_REDIRECTS = 5
  private const val NOTIFICATION_ID = 2
  private val busy = AtomicBoolean(false)
  private const val TAG = "BRUpdate"
  private const val RESUME_GRACE_MS = 3_000L
  private class Pending(val promise: Promise, val sessionId: Int)
  private val pending = AtomicReference<Pending?>()
  private val handler = Handler(Looper.getMainLooper())
  private const val NO_SESSION = -1
  private val staleSession = AtomicInteger(NO_SESSION)
  private val listening = AtomicBoolean(false)
  private val resumeCheck = Runnable { expirePending() }

  fun install(ctx: Context, url: String, sha256: String, promise: Promise) {
    if (!busy.compareAndSet(false, true)) {
      promise.reject("BUSY", "an update is already running")
      return
    }
    abandonStale(ctx)
    if (!start(ctx, url, sha256, promise)) {
      busy.set(false)
    }
  }

  /** Called by UpdateInstallReceiver when the session ends: success when code is null. */
  fun finish(ctx: Context, code: String?, message: String?) {
    ctx.getSystemService(NotificationManager::class.java).cancel(NOTIFICATION_ID)
    val promise = pending.getAndSet(null)?.promise ?: return
    busy.set(false)
    if (code == null) promise.resolve(null) else promise.reject(code, message)
  }

  /** The user left the system confirm screen without an answer: free the Update button. The session stays open, so a slow install can still finish; install() abandons it later. */
  private fun expirePending() {
    val old = pending.getAndSet(null) ?: return
    staleSession.set(old.sessionId)
    busy.set(false)
    old.promise.reject("UNCONFIRMED", "install was not confirmed")
  }

  private fun abandonStale(ctx: Context) {
    val id = staleSession.getAndSet(NO_SESSION)
    if (id == NO_SESSION) return
    try {
      ctx.packageManager.packageInstaller.abandonSession(id)
    } catch (err: RuntimeException) {
      Log.w(TAG, "abandonSession failed: ${err.javaClass.simpleName}")
    }
  }

  private fun listenForResume(ctx: Context) {
    val react = ctx as? ReactContext ?: return
    if (!listening.compareAndSet(false, true)) return
    react.addLifecycleEventListener(
      object : LifecycleEventListener {
        override fun onHostResume() {
          if (pending.get() != null) handler.postDelayed(resumeCheck, RESUME_GRACE_MS)
        }

        override fun onHostPause() = handler.removeCallbacks(resumeCheck)

        override fun onHostDestroy() = handler.removeCallbacks(resumeCheck)
      },
    )
  }

  /** The system confirm screen cannot open from the background, so a notification opens it instead. */
  fun showConfirm(ctx: Context, confirm: Intent) {
    val info = ActivityManager.RunningAppProcessInfo().also { ActivityManager.getMyMemoryState(it) }
    if (info.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND) {
      ctx.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      return
    }
    val open = PendingIntent.getActivity(ctx, 0, confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE)
    val note =
      Notification.Builder(ctx, SessionService.channel(ctx))
        .setSmallIcon(R.drawable.ic_stat_brcode)
        .setContentTitle("BRcode update")
        .setContentText("Tap to finish the update")
        .setContentIntent(open)
        .setAutoCancel(true)
        .build()
    ctx.getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, note)
  }

  /** Returns true when the install session is committed and the promise waits for the receiver. */
  private fun start(ctx: Context, url: String, sha256: String, promise: Promise): Boolean {
    if (!allowedUrl(url)) {
      promise.reject("NETWORK", "update url must use https")
      return false
    }
    if (!ctx.packageManager.canRequestPackageInstalls()) {
      val settings =
        Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${ctx.packageName}"))
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      ctx.startActivity(settings)
      promise.reject("PERMISSION", "allow installs from this app, then update again")
      return false
    }
    val apk = File(ctx.cacheDir, "update/BRcode-update.apk")
    val digest =
      try {
        download(url, apk)
      } catch (err: Exception) {
        apk.delete()
        promise.reject("NETWORK", "download failed", err)
        return false
      }
    if (!digest.equals(sha256.trim(), ignoreCase = true)) {
      apk.delete()
      promise.reject("CHECKSUM", "sha256 does not match")
      return false
    }
    if (!sameSigner(ctx, apk)) {
      apk.delete()
      promise.reject("SIGNATURE", "update is not signed by this app's certificate")
      return false
    }
    listenForResume(ctx)
    try {
      commit(ctx, apk, promise)
    } catch (err: Exception) {
      pending.set(null)
      promise.reject("NETWORK", "install session failed", err)
      return false
    }
    return true
  }

  private fun allowedUrl(url: String) =
    url.startsWith("https://") || (BuildConfig.DEBUG && url.startsWith("http://127.0.0.1:"))

  /** Streams url into dest and returns the SHA-256 hex. Follows redirects by hand, https only. */
  private fun download(url: String, dest: File): String {
    var target = url
    repeat(MAX_REDIRECTS + 1) {
      val conn = URL(target).openConnection() as HttpURLConnection
      conn.instanceFollowRedirects = false
      conn.connectTimeout = 30_000
      conn.readTimeout = 60_000
      try {
        val code = conn.responseCode
        if (code in 300..399) {
          val next = URL(URL(target), conn.getHeaderField("Location") ?: error("redirect without location"))
          check(next.protocol == "https") { "redirect to non-https" }
          target = next.toString()
          return@repeat
        }
        check(code == 200) { "http $code" }
        dest.parentFile?.mkdirs()
        dest.delete()
        val sha = MessageDigest.getInstance("SHA-256")
        conn.inputStream.use { input ->
          dest.outputStream().use { out ->
            val buf = ByteArray(64 * 1024)
            while (true) {
              val n = input.read(buf)
              if (n < 0) break
              sha.update(buf, 0, n)
              out.write(buf, 0, n)
            }
          }
        }
        return sha.digest().toHex()
      } finally {
        conn.disconnect()
      }
    }
    error("too many redirects")
  }

  private fun ByteArray.toHex() = joinToString("") { "%02x".format(it) }

  private fun sameSigner(ctx: Context, apk: File): Boolean {
    val pm = ctx.packageManager
    val flags = PackageManager.GET_SIGNING_CERTIFICATES
    val archive = pm.getPackageArchiveInfo(apk.path, flags) ?: return false
    if (archive.packageName != ctx.packageName) {
      return false
    }
    val installed = pm.getPackageInfo(ctx.packageName, flags)
    val have = certs(archive)
    return have.isNotEmpty() && have == certs(installed)
  }

  private fun certs(info: PackageInfo): Set<String> =
    info.signingInfo?.apkContentsSigners.orEmpty().map {
      MessageDigest.getInstance("SHA-256").digest(it.toByteArray()).toHex()
    }.toSet()

  private fun commit(ctx: Context, apk: File, promise: Promise) {
    val installer = ctx.packageManager.packageInstaller
    val id = installer.createSession(PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL))
    installer.openSession(id).use { session ->
      apk.inputStream().use { input ->
        session.openWrite("BRcode-update.apk", 0, apk.length()).use { out ->
          input.copyTo(out)
          session.fsync(out)
        }
      }
      // Explicit and not exported: only our receiver gets the status. PackageInstaller fills in the extras, so the intent must be mutable.
      val status = Intent(ctx, UpdateInstallReceiver::class.java).setComponent(ComponentName(ctx, UpdateInstallReceiver::class.java))
      val statusIntent = PendingIntent.getBroadcast(ctx, id, status, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE)
      pending.set(Pending(promise, id))
      session.commit(statusIntent.intentSender)
    }
  }
}
