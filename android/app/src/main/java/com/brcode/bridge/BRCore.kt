/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

package com.brcode.bridge

import android.util.Log
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.soloader.SoLoader

class BRCore(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

    companion object {
        // LOAD: This runs only when the Java Module is instantiated by React Native.
        // At this point, "libreactnative.so" is already loaded, so it is safe!
        init {
            try {
                SoLoader.loadLibrary("BRCore")
                Log.i("BRCore", "C++ Library loaded successfully via Module Init")
            } catch (e: Exception) {
                Log.e("BRCore", "CRITICAL: Failed to load libBRCore.so", e)
            }
        }

        @JvmStatic
        external fun nativeInstall(jsiPtr: Long, callInvokerPtr: Long)
    }

    override fun getName(): String {
        return "BRCore"
    }

    @ReactMethod(isBlockingSynchronousMethod = true)
    fun install(): Boolean {
        try {
            Log.i("BRCore", "install() called")
            val context = reactApplicationContext
            if (context.javaScriptContextHolder != null) {
                val jsiPtr = context.javaScriptContextHolder!!.get()
                nativeInstall(jsiPtr, 0L)
                return true
            }
        } catch (e: Exception) {
            Log.e("BRCore", "Install failed: " + e.message)
        }
        return false
    }
}
