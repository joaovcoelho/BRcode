/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

#include <jsi/jsi.h>
#include <android/log.h>
#include <string>

#define LOG_TAG "BRCore"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, LOG_TAG, __VA_ARGS__)

using namespace facebook::jsi;
using namespace std;

namespace brcode {

    void install(Runtime& runtime) {
        LOGI("Installing BRCore JSI bindings...");

        // 1. Create the object that will live in JS
        auto brcoreObject = Object(runtime);

        // 2. Define 'getArchitecture'
        auto getArchitectureProp = PropNameID::forAscii(runtime, "getArchitecture");
        
        auto getArchitectureFunc = Function::createFromHostFunction(
            runtime,
            getArchitectureProp,
            0, 
            [](Runtime& rt, const Value& thisVal, const Value* args, size_t count) -> Value {
                // Hardcoded return for Phase 1 Validation
                return String::createFromAscii(rt, "arm64-v8a");
            }
        );

        brcoreObject.setProperty(runtime, getArchitectureProp, getArchitectureFunc);

        // 3. Inject into global scope
        runtime.global().setProperty(runtime, "BRCore", brcoreObject);

        LOGI("JSI Connection Successful");
    }
}
