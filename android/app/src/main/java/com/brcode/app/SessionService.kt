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
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import androidx.core.content.ContextCompat

/**
 * specialUse foreground service alive while any holder is (KTD24). Holders today are PTY sessions;
 * the extension host sidecar and debug sessions join in later phases. Android 12+ otherwise freezes or kills the app's child processes in the background.
 *
 * It also shows the agent work and holds its wake lock; that state is used on the main thread only.
 */
class SessionService : Service() {

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    // startForeground first: startForegroundService requires it even if we stop right away.
    val n = count()
    val view = status(System.currentTimeMillis(), pluggedIn(this)).view
    val note = notification(this, n, view)
    posts.delay(SystemClock.elapsedRealtime())
    if (Build.VERSION.SDK_INT >= 34) {
      startForeground(NOTIFICATION_ID, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    } else {
      startForeground(NOTIFICATION_ID, note)
    }
    shown = n to view
    update(applicationContext)
    if (count() == 0) {
      stopSelf()
    }
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    update(applicationContext)
    super.onDestroy()
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    forgetWork(applicationContext)
    super.onTaskRemoved(rootIntent)
  }

  companion object {
    private const val CHANNEL = "sessions"
    private const val NOTIFICATION_ID = 1
    private val holders = mutableSetOf<String>()
    private val main = Handler(Looper.getMainLooper())
    private val tick = Any()
    private var work = AgentWork()
    private var workedUntil = 0L
    private var choice: Boolean? = null
    private var workSince: Long? = null
    private val posts = PostThrottle()
    private val batteryHold = BatteryHold()
    private var shown: Pair<Int, AgentView>? = null
    private var wakeLock: PowerManager.WakeLock? = null
    private var powerReceiver: BroadcastReceiver? = null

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

    fun setWork(ctx: Context, next: AgentWork) {
      val app = ctx.applicationContext
      main.post {
        workedUntil = workedUntilAfter(work, next, System.currentTimeMillis(), workedUntil)
        work = next
        choice = choiceAfter(choice, next.keepAwake)
        AgentNotifications.alerts(app, next.alerts)
        update(app)
      }
    }

    /**
     * The screen is gone, and with it the React tree that reports the work: nothing would end a line, so drop them
     * all and the wake lock, and leave only the sessions notification.
     */
    fun forgetWork(ctx: Context) = setWork(ctx, AgentWork(releaseNow = true))

    fun choose(ctx: Context, keepAwakeOnBattery: Boolean) {
      choice = keepAwakeOnBattery
      update(ctx.applicationContext)
    }

    private fun refresh(ctx: Context) {
      main.post { update(ctx) }
    }

    private fun status(now: Long, pluggedIn: Boolean): AgentStatus {
      workedUntil = workedUntil(work, now, workedUntil)
      val status = agentStatus(work, now, pluggedIn, choice, workedUntil)
      workSince = if (status.view.rows.isEmpty()) null else workSince ?: now
      return status
    }

    fun pluggedIn(ctx: Context): Boolean =
      (ctx.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        ?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0) != 0

    private fun update(ctx: Context, pluggedIn: Boolean = pluggedIn(ctx)) {
      main.removeCallbacksAndMessages(tick)
      val n = count()
      val now = System.currentTimeMillis()
      val elapsed = SystemClock.elapsedRealtime()
      val status = status(now, pluggedIn)
      wake(ctx, status.wakeUntil?.takeIf { n > 0 }?.minus(now))
      watchPower(ctx, n > 0 && status.active)
      val held = wakeLock?.isHeld == true && !pluggedIn
      if (batteryHold.update(elapsed, held)) AgentNotifications.warnLongHold(ctx)
      if (!held) AgentNotifications.cancelLongHold(ctx)
      if (n == 0) {
        shown = null
        return
      }
      val waits = mutableListOf<Long>()
      status.nextAt?.let { waits += it - now }
      batteryHold.dueAt?.let { waits += it - elapsed }
      // Only a change is posted, so a swiped notification returns when there is news and not at each message.
      if (shown != n to status.view) {
        val wait = posts.delay(elapsed)
        if (wait > 0) {
          waits += wait
        } else {
          shown = n to status.view
          ctx.getSystemService(NotificationManager::class.java)
            .notify(NOTIFICATION_ID, notification(ctx, n, status.view))
        }
      }
      waits.minOrNull()?.let { main.postDelayed({ update(ctx) }, tick, it) }
    }

    private fun wake(ctx: Context, ms: Long?) {
      if (ms == null) {
        wakeLock?.let { if (it.isHeld) it.release() }
        return
      }
      val lock =
        wakeLock
          ?: ctx.getSystemService(PowerManager::class.java)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "BRcode:agentWork")
            .apply { setReferenceCounted(false) }
            .also { wakeLock = it }
      // Each acquire restarts the timeout.
      lock.acquire(ms)
    }

    private fun watchPower(ctx: Context, wanted: Boolean) {
      if (wanted && powerReceiver == null) {
        val receiver =
          object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) =
              update(ctx, intent.action == Intent.ACTION_POWER_CONNECTED)
          }
        val filter = IntentFilter(Intent.ACTION_POWER_CONNECTED).apply { addAction(Intent.ACTION_POWER_DISCONNECTED) }
        ContextCompat.registerReceiver(ctx, receiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
        powerReceiver = receiver
      } else if (!wanted) {
        powerReceiver?.let { ctx.unregisterReceiver(it) }
        powerReceiver = null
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

    private fun notification(ctx: Context, n: Int, view: AgentView): Notification {
      channel(ctx)
      val open =
        view.waitingKey?.let { AgentNotifications.openSession(ctx, it) }
          ?: PendingIntent.getActivity(
            ctx,
            0,
            Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE,
          )
      val sessions = if (n == 1) "1 session running" else "$n sessions running"
      val builder =
        AgentNotifications.builder(ctx, CHANNEL, R.drawable.ic_stat_agent)
          .setContentTitle("BRcode")
          .setContentText(sessions)
          .setContentIntent(open)
          .setOngoing(true)
      if (view.rows.isEmpty()) return builder.build()

      val title = view.title ?: "BRcode"
      builder
        .setContentTitle(title)
        .setContentText(view.collapsed)
        .setStyle(Notification.BigTextStyle().bigText(view.expanded.joinToString("\n")))
        .setWhen(workSince ?: System.currentTimeMillis())
        .setShowWhen(true)
        .setOnlyAlertOnce(true)
        .addAction(AgentNotifications.action("Stop", AgentNotifications.stop(ctx)))
        .setVisibility(Notification.VISIBILITY_PRIVATE)
        .setPublicVersion(
          AgentNotifications.builder(ctx, CHANNEL, R.drawable.ic_stat_agent).setContentTitle(title).build(),
        )
      if (view.mayPause) {
        val keep =
          PendingIntent.getBroadcast(ctx, 0, Intent(ctx, KeepAwakeReceiver::class.java), PendingIntent.FLAG_IMMUTABLE)
        builder.addAction(AgentNotifications.action("Keep awake on battery", keep))
      }
      return builder.build()
    }
  }
}
