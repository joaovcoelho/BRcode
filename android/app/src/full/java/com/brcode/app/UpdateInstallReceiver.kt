/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import androidx.core.content.IntentCompat

/** Receives the PackageInstaller status: shows the confirm screen when needed, and ends the install call on success or failure. */
class UpdateInstallReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, -1)) {
      PackageInstaller.STATUS_PENDING_USER_ACTION -> {
        val confirm = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java) ?: return
        UpdateInstaller.showConfirm(context, confirm)
      }
      PackageInstaller.STATUS_SUCCESS -> UpdateInstaller.finish(context, null, null)
      PackageInstaller.STATUS_FAILURE_ABORTED -> UpdateInstaller.finish(context, "ABORTED", "update was cancelled")
      else ->
        UpdateInstaller.finish(
          context,
          "INSTALL_FAILED",
          intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "install failed ($status)",
        )
    }
  }
}
