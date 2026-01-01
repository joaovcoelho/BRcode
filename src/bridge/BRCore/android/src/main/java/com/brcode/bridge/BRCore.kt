/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

package com.brcode.bridge

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class BRCore : Module() {
  // Load the native library
  companion object {
    init {
      try {
        System.loadLibrary("brcore")
      } catch (e: Exception) {
        android.util.Log.e("BRCore", "Failed to load native library: ${e.message}")
      }
    }
  }

  // Native method to install JSI bindings
  private external fun nativeInstall(jsiRuntimePointer: Long, jsCallInvokerPointer: Long)

  // Bare minimum module definition for JSI bridge registration.
  // Actual functionality will be implemented via C++ JSI bindings.
  override fun definition() = ModuleDefinition {
    // Sets the name of the module that JavaScript code will use to refer to the module.
    // The module will be accessible from `requireNativeModule('brcore')` in JavaScript.
    Name("brcore")
    
    // The "OnCreate" hook is where we install JSI bindings.
    OnCreate {
      try {
        // Get JSI runtime pointer and install the native bindings
        val jsiRuntimePointer = appContext.jsiInterop?.jsiRuntimePointer ?: 0L
        val jsCallInvokerPointer = appContext.jsiInterop?.jsCallInvokerHolder?.callInvokerPointer ?: 0L
        
        if (jsiRuntimePointer != 0L) {
          nativeInstall(jsiRuntimePointer, jsCallInvokerPointer)
          android.util.Log.i("BRCore", "JSI bindings installed successfully")
        } else {
          android.util.Log.e("BRCore", "JSI Runtime not available")
        }
      } catch (e: Exception) {
        android.util.Log.e("BRCore", "Failed to install JSI bindings: ${e.message}")
      }
    // The "OnCreate" hook is where we load our C++ library.
    OnCreate {
      System.loadLibrary("brcore")
    }
  }
}
