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
        init {
            try {
                // Load the C++ library. 
                // Note: Ensure your CMakeLists.txt outputs 'libBRCore.so' (or change this string to "brcore")
                SoLoader.loadLibrary("BRCore")
            } catch (e: Exception) {
                Log.e("BRCore", "Failed to load C++ library: " + e.message)
            }
        }

        // Native method to install JSI bindings (implemented in C++)
        @JvmStatic
        external fun nativeInstall(jsiPtr: Long, callInvokerPtr: Long)
    }

    override fun getName(): String {
        return "BRCore"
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
                
                // 2. Pass 0L for the CallInvoker for now (Phase 1)
                // This matches the signature expected by JNI_OnLoad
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
