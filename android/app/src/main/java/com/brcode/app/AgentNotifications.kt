/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import org.json.JSONObject

/** The alerts per session, and what the user tapped in any notification until JavaScript takes it. */
object AgentNotifications {
  /**
   * The manifest alias of MainActivity that is not exported. MainActivity takes an action only from an intent that
   * arrived through it: other apps cannot start it, and they can start MainActivity with any extras.
   */
  private const val ALIAS = "com.brcode.app.NotificationAction"
  private const val KIND = "kind"
  private const val KEY = "key"
  private const val ALERT_ID = 2
  private const val LONG_HOLD_ID = 3
  private const val LONG_HOLD_CHANNEL = "longBatteryWork"
  const val ONLY_WHILE_CHARGING = "onlyWhileCharging"
  private val ACCENT = 0xFF297AA0.toInt()

  private val actions = ArrayDeque<String>()
  private val shown = mutableMapOf<String, Boolean>()

  @Volatile var onAction: (() -> Unit)? = null

  fun take(): String? = synchronized(actions) { actions.removeFirstOrNull() }

  fun queue(kind: String, key: String? = null) {
    val action = JSONObject().put(KIND, kind).putOpt(KEY, key).toString()
    synchronized(actions) { if (action !in actions) actions.add(action) }
    onAction?.invoke()
  }

  fun opened(ctx: Context, intent: Intent) {
    if (intent.component?.className != ALIAS) return
    when (intent.getStringExtra(KIND)) {
      "stop" -> {
        // A button does not remove its notification.
        cancelLongHold(ctx)
        queue("stop")
      }
      "openSession" -> {
        val key = intent.getStringExtra(KEY) ?: return
        ctx.getSystemService(NotificationManager::class.java).cancel(key, ALERT_ID)
        queue("openSession", key)
      }
    }
  }

  fun openSession(ctx: Context, key: String): PendingIntent = activity(ctx, "openSession", key)

  fun stop(ctx: Context): PendingIntent = activity(ctx, "stop", null)

  private fun activity(ctx: Context, kind: String, key: String?): PendingIntent =
    PendingIntent.getActivity(
      ctx,
      0,
      Intent()
        .setComponent(ComponentName(ctx.packageName, ALIAS))
        // Extras do not tell PendingIntents apart; the identifier does.
        .setIdentifier("$kind:${key.orEmpty()}")
        .putExtra(KIND, kind)
        .putExtra(KEY, key)
        .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

  fun action(title: String, intent: PendingIntent): Notification.Action =
    Notification.Action.Builder(null, title, intent).build()

  /** A new process: what the old one said is no longer true. Alerts outlive their process. */
  fun clearOld(ctx: Context) {
    val manager = ctx.getSystemService(NotificationManager::class.java)
    for (active in manager.activeNotifications) {
      if (active.id == ALERT_ID || active.id == LONG_HOLD_ID) manager.cancel(active.tag, active.id)
    }
  }

  fun builder(ctx: Context, channel: String, icon: Int): Notification.Builder =
    Notification.Builder(ctx, channel).setSmallIcon(icon).setColor(ACCENT)

  fun alerts(ctx: Context, alerts: List<AgentAlert>) {
    val manager = ctx.getSystemService(NotificationManager::class.java)
    val (gone, fresh) = alertChanges(shown, alerts)
    gone.forEach {
      manager.cancel(it, ALERT_ID)
      shown.remove(it)
    }
    for (alert in fresh) {
      val id = if (alert.waiting) "agentWaiting" else "agentFinished"
      val name = if (alert.waiting) "Agent waiting for you" else "Agent finished"
      val icon = if (alert.waiting) R.drawable.ic_stat_waiting else R.drawable.ic_stat_finished
      // Android does not let an app change these after the channel exists.
      manager.createNotificationChannel(
        NotificationChannel(
          id,
          name,
          if (alert.waiting) NotificationManager.IMPORTANCE_HIGH else NotificationManager.IMPORTANCE_DEFAULT,
        ).apply {
          vibrationPattern = if (alert.waiting) longArrayOf(0, 250, 150, 250) else longArrayOf(0, 250)
        },
      )
      val state = if (alert.waiting) "Waiting for you" else "Finished"
      val open = openSession(ctx, alert.key)
      // Cancel first: an update would keep the other state's sound.
      manager.cancel(alert.key, ALERT_ID)
      manager.notify(
        alert.key,
        ALERT_ID,
        builder(ctx, id, icon)
          .setContentTitle("Session: ${alert.title}")
          .setContentText(if (alert.agent.isEmpty()) state else "${alert.agent} - $state")
          .setContentIntent(open)
          .addAction(action("Open Session", open))
          .setAutoCancel(true)
          .setVisibility(Notification.VISIBILITY_PRIVATE)
          .setPublicVersion(builder(ctx, id, icon).setContentTitle(name).build())
          .build(),
      )
      shown[alert.key] = alert.waiting
    }
  }

  fun warnLongHold(ctx: Context) {
    val manager = ctx.getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(
      NotificationChannel(LONG_HOLD_CHANNEL, "Long work on battery", NotificationManager.IMPORTANCE_DEFAULT),
    )
    val only =
      PendingIntent.getBroadcast(
        ctx,
        0,
        Intent(ctx, KeepAwakeReceiver::class.java).setAction(ONLY_WHILE_CHARGING),
        PendingIntent.FLAG_IMMUTABLE,
      )
    manager.notify(
      LONG_HOLD_ID,
      builder(ctx, LONG_HOLD_CHANNEL, R.drawable.ic_stat_agent)
        .setContentTitle("Awake for 2 hours")
        .setContentText("On battery. Work is still running.")
        .setContentIntent(PendingIntent.getActivity(ctx, 0, Intent(ctx, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE))
        .addAction(action("Stop", stop(ctx)))
        .addAction(action("Only while charging", only))
        .setAutoCancel(true)
        .setVisibility(Notification.VISIBILITY_PUBLIC)
        .build(),
    )
  }

  fun cancelLongHold(ctx: Context) =
    ctx.getSystemService(NotificationManager::class.java).cancel(LONG_HOLD_ID)
}

/** "Keep awake on battery" and "Only while charging": both take effect without opening the app. */
class KeepAwakeReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val onlyWhileCharging = intent.action == AgentNotifications.ONLY_WHILE_CHARGING
    SessionService.choose(context, !onlyWhileCharging)
    AgentNotifications.queue(if (onlyWhileCharging) AgentNotifications.ONLY_WHILE_CHARGING else "keepAwakeOnBattery")
  }
}
