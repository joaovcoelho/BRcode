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

class BRCore(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

    companion object {
        // Native method declaration (matches JNI_OnLoad.cpp)
        @JvmStatic
        external fun nativeInstall(jsiPtr: Long, callInvokerPtr: Long)
    }

    override fun getName(): String {
        return "BRCore" // Name exposed to NativeModules in JS
    }

    @ReactMethod(isBlockingSynchronousMethod = true)
    fun install(): Boolean {
        try {
            Log.i("BRCore", "install() called from JavaScript")
            val context = reactApplicationContext
            if (context.javaScriptContextHolder != null) {
                // Get the pointer to the C++ JSI Runtime
                val jsiPtr = context.javaScriptContextHolder!!.get()
                
                // Call the C++ installer
                nativeInstall(jsiPtr, 0L)
                return true
            } else {
                Log.e("BRCore", "JSI Runtime is null")
            }
        } catch (e: Exception) {
            Log.e("BRCore", "Failed to install bindings: " + e.message)
        }
        return false
    }
}
