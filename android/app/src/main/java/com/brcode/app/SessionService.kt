/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */
package com.brcode.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder

/**
 * specialUse foreground service alive while any holder is (KTD24). Holders today are PTY sessions;
 * the extension host sidecar and debug sessions join in later phases. Android 12+ otherwise freezes or kills the app's child processes in the background.
 */
class SessionService : Service() {

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    // startForeground first: startForegroundService requires it even if we stop right away.
    val note = notification(this, count())
    if (Build.VERSION.SDK_INT >= 34) {
      startForeground(NOTIFICATION_ID, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    } else {
      startForeground(NOTIFICATION_ID, note)
    }
    if (count() == 0) {
      stopSelf()
    }
    return START_NOT_STICKY
  }

  companion object {
    private const val CHANNEL = "sessions"
    private const val NOTIFICATION_ID = 1
    private val holders = mutableSetOf<String>()

    private fun count(): Int = synchronized(holders) { holders.size }

    fun acquire(ctx: Context, tag: String) {
      val app = ctx.applicationContext
      val first = synchronized(holders) { holders.add(tag) && holders.size == 1 }
      if (first) {
        // Only called from a user action in the foreground, where FGS start is allowed.
        val intent = Intent(app, SessionService::class.java)
        try {
          if (Build.VERSION.SDK_INT >= 26) app.startForegroundService(intent) else app.startService(intent)
        } catch (err: Exception) {
          // Not a holder after all, so the next acquire retries the start instead of only refreshing.
          synchronized(holders) { holders.remove(tag) }
          throw err
        }
      } else {
        refresh(app)
      }
    }

    fun release(ctx: Context, tag: String) {
      val app = ctx.applicationContext
      val empty = synchronized(holders) { holders.remove(tag) && holders.isEmpty() }
      if (empty) {
        app.stopService(Intent(app, SessionService::class.java))
      } else {
        refresh(app)
      }
    }

    private fun refresh(ctx: Context) {
      val n = count()
      if (n > 0) {
        ctx.getSystemService(NotificationManager::class.java)
          .notify(NOTIFICATION_ID, notification(ctx, n))
      }
    }

    /** The notification channel id; creates the channel (a no-op when it exists). */
    fun channel(ctx: Context): String {
      if (Build.VERSION.SDK_INT >= 26) {
        ctx.getSystemService(NotificationManager::class.java).createNotificationChannel(
          NotificationChannel(CHANNEL, "Running sessions", NotificationManager.IMPORTANCE_LOW),
        )
      }
      return CHANNEL
    }

    private fun notification(ctx: Context, n: Int): Notification {
      channel(ctx)
      val open =
        PendingIntent.getActivity(
          ctx,
          0,
          Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
          PendingIntent.FLAG_IMMUTABLE,
        )
      @Suppress("DEPRECATION")
      val builder =
        if (Build.VERSION.SDK_INT >= 26) Notification.Builder(ctx, CHANNEL) else Notification.Builder(ctx)
      return builder
        .setSmallIcon(R.mipmap.ic_launcher)
        .setContentTitle("BRcode")
        .setContentText(if (n == 1) "1 session running" else "$n sessions running")
        .setContentIntent(open)
        .setOngoing(true)
        .build()
    }
  }
}
