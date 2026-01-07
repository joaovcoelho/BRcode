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
                // Load native library when class is loaded (before module instance creation)
                // This prevents crashes when BRCorePackage creates the module
                SoLoader.loadLibrary("BRCore")
                Log.i("BRCore", "Native library loaded successfully in init block")
            } catch (e: Exception) {
                Log.e("BRCore", "Failed to load native library in init: ${e.message}", e)
                // Don't rethrow - let install() method handle the error gracefully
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
            Log.i("BRCore", "install() called - installing JSI bindings...")
            
            val context = reactApplicationContext
            if (context.javaScriptContextHolder != null) {
                val jsiPtr = context.javaScriptContextHolder!!.get()
                nativeInstall(jsiPtr, 0L)
                Log.i("BRCore", "JSI bindings installed successfully!")
                return true
            } else {
                Log.e("BRCore", "JSI Runtime not available (ContextHolder is null)")
            }
        } catch (e: Exception) {
            Log.e("BRCore", "Install failed: ${e.message}", e)
        }
        return false
    }
}
