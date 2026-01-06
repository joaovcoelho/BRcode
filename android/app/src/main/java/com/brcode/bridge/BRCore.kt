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
        // REMOVED init {} block. 
        // We will load the library strictly on demand.
        
        @JvmStatic
        external fun nativeInstall(jsiPtr: Long, callInvokerPtr: Long)
    }

    override fun getName(): String {
        return "BRCore"
    }

    @ReactMethod(isBlockingSynchronousMethod = true)
    fun install(): Boolean {
        try {
            Log.i("BRCore", "install() called - Loading C++ Library now...")
            
            // --- THE FIX: SUPER LAZY LOADING ---
            // We load the library ONLY when JS asks for it.
            // At this point, React Native is 100% ready.
            SoLoader.loadLibrary("BRCore")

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
