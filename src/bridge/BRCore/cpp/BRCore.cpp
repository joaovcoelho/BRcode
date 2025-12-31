/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

#include <jsi/jsi.h>
#include <string>

using namespace facebook::jsi;
using namespace std;

namespace brcode {

  /**
   * Installs the BRCore JSI bindings into the global JavaScript object.
   * This allows the TS layer to call `global.BRCore.getArchitecture()`.
   */
  void install(Runtime &jsiRuntime) {
    auto brcoreModuleName = "BRCore";
    auto object = Object(jsiRuntime);

    // Function: getArchitecture()
    // Returns the native CPU architecture (e.g., "arm64-v8a")
    auto getArchitecture = Function::createFromHostFunction(
      jsiRuntime,
      PropNameID::forAscii(jsiRuntime, "getArchitecture"),
      0, // Number of arguments
      [](Runtime &runtime, const Value &thisValue, const Value *arguments, size_t count) -> Value {
        #if defined(__arm64__) || defined(__aarch64__)
          return String::createFromAscii(runtime, "arm64-v8a");
        #else
          return String::createFromAscii(runtime, "unknown-arch");
        #endif
      }
    );

    object.setProperty(jsiRuntime, "getArchitecture", move(getArchitecture));
    jsiRuntime.global().setProperty(jsiRuntime, brcoreModuleName, move(object));
  }
}
