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
        // We removed the 'init' block because MainApplication.kt now handles 
        // library loading safely with a user-visible error trap.

        // Native method to install JSI bindings (implemented in C++)
        @JvmStatic
        external fun nativeInstall(jsiPtr: Long, callInvokerPtr: Long)
    }

    override fun getName(): String {
        // CHANGED: Lowercase "brcore" to match TypeScript requireNativeModule('brcore')
        return "brcore"
    }

    // This method replaces the 'OnCreate' hook.
    // Call 'BRCore.install()' from JavaScript to trigger the binding.
    @ReactMethod(isBlockingSynchronousMethod = true)
    fun install(): Boolean {
        try {
            val context = reactApplicationContext
            if (context.javaScriptContextHolder != null) {
                // 1. Get the pointer to the C++ JSI Runtime
                val jsiPtr = context.javaScriptContextHolder!!.get()

                // 2. Pass 0L for the CallInvoker for Phase 1
                nativeInstall(jsiPtr, 0L)

                Log.i("BRCore", "JSI Bindings Installed via Standard Bridge!")
                return true
            } else {
                Log.e("BRCore", "JSI Runtime not available (ContextHolder is null)")
            }
        } catch (e: Exception) {
            Log.e("BRCore", "Failed to install JSI bindings: " + e.message)
        }
        return false
    }
}
