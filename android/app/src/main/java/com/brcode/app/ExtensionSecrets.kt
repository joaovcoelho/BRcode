/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONObject

/** Extension secrets: AES-GCM under an Android Keystore key, in the app's no-backup folder. */
object ExtensionSecrets {
  private const val ALIAS = "brcode.extension-secrets"
  private const val FILE = "extension-secrets.json"
  private const val IV_BYTES = 12
  private const val TAG_BITS = 128

  @Synchronized
  fun get(ctx: Context, extensionId: String, key: String): String? {
    val slot = slot(extensionId, key)
    val store = read(ctx)
    val stored = store.optString(slot, "")
    if (stored.isEmpty()) return null
    return try {
      decrypt(slot, Base64.decode(stored, Base64.NO_WRAP))
    } catch (_: Exception) {
      // Key lost (restore or reinstall): the value is unreadable, so drop it.
      store.remove(slot)
      write(ctx, store)
      null
    }
  }

  @Synchronized
  fun set(ctx: Context, extensionId: String, key: String, value: String) {
    val slot = slot(extensionId, key)
    val store = read(ctx)
    store.put(slot, Base64.encodeToString(encrypt(slot, value), Base64.NO_WRAP))
    write(ctx, store)
  }

  @Synchronized
  fun delete(ctx: Context, extensionId: String, key: String) {
    val store = read(ctx)
    store.remove(slot(extensionId, key))
    write(ctx, store)
  }

  @Synchronized
  fun keys(ctx: Context, extensionId: String): List<String> {
    val prefix = slot(extensionId, "")
    return read(ctx).keys().asSequence().filter { it.startsWith(prefix) }.map { it.substring(prefix.length) }.toList()
  }

  private fun slot(extensionId: String, key: String) = "${extensionId.lowercase()}\u0000$key"

  private fun secretKey(): SecretKey {
    val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (keyStore.getKey(ALIAS, null) as? SecretKey)?.let { return it }
    val spec =
      KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build()
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
      .apply { init(spec) }
      .generateKey()
  }

  private fun encrypt(slot: String, value: String): ByteArray {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, secretKey()) }
    cipher.updateAAD(slot.toByteArray())
    return cipher.iv + cipher.doFinal(value.toByteArray())
  }

  private fun decrypt(slot: String, data: ByteArray): String {
    val cipher =
      Cipher.getInstance("AES/GCM/NoPadding").apply {
        init(Cipher.DECRYPT_MODE, secretKey(), GCMParameterSpec(TAG_BITS, data, 0, IV_BYTES))
      }
    cipher.updateAAD(slot.toByteArray())
    return String(cipher.doFinal(data, IV_BYTES, data.size - IV_BYTES))
  }

  private fun read(ctx: Context): JSONObject {
    val file = File(ctx.noBackupFilesDir, FILE)
    return if (file.exists()) JSONObject(file.readText()) else JSONObject()
  }

  private fun write(ctx: Context, store: JSONObject) {
    val file = File(ctx.noBackupFilesDir, FILE)
    val tmp = File(ctx.noBackupFilesDir, "$FILE.tmp")
    tmp.writeText(store.toString())
    if (!tmp.renameTo(file)) throw java.io.IOException("rename failed")
  }
}
