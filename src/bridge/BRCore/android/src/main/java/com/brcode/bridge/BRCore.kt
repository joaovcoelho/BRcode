/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

package com.brcode.bridge

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class BRCore : Module() {
  // Bare minimum module definition for JSI bridge registration.
  // Actual functionality will be implemented via C++ JSI bindings.
  override fun definition() = ModuleDefinition {
    // Sets the name of the module that JavaScript code will use to refer to the module.
    // The module will be accessible from `requireNativeModule('brcore')` in JavaScript.
    Name("brcore")
    
    // Loads the C++ shared library (.so) compiled by CMake.
    // This allows the JNI_OnLoad logic to inject JSI bindings.
    OnCreate {
      System.loadLibrary("brcore")
    }
  }
}
