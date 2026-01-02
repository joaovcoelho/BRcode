/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

#include <jsi/jsi.h>
#include <android/log.h>
#include <memory>

#define LOG_TAG "BRCore"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, LOG_TAG, __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, LOG_TAG, __VA_ARGS__)

using namespace facebook::jsi;

namespace brcode {

/**
 * Install JSI bindings for BRCore into the JavaScript Runtime.
 * This function is called from JNI when the JS Runtime is ready.
 */
void install(Runtime& runtime) {
    LOGI("Installing BRCore JSI bindings...");
    
    try {
        // Create a BRCore object with getArchitecture() method
        auto brcoreObject = Object(runtime);
        
        // Define the getArchitecture() function
        auto getArchitectureFunction = Function::createFromHostFunction(
            runtime,
            PropNameID::forAscii(runtime, "getArchitecture"),
            0,
            [](Runtime& rt, const Value& thisValue, const Value* args, size_t count) -> Value {
                LOGI("getArchitecture() called from JSI");
                // Return the Android architecture (typically arm64-v8a or armeabi-v7a)
                #if defined(__aarch64__)
                    return String::createFromAscii(rt, "arm64-v8a");
                #elif defined(__arm__)
                    return String::createFromAscii(rt, "armeabi-v7a");
                #elif defined(__x86_64__)
                    return String::createFromAscii(rt, "x86_64");
                #elif defined(__i386__)
                    return String::createFromAscii(rt, "x86");
                #else
                    return String::createFromAscii(rt, "unknown");
                #endif
            }
        );
        
        brcoreObject.setProperty(runtime, "getArchitecture", std::move(getArchitectureFunction));
        
        // Install BRCore to global object
        runtime.global().setProperty(runtime, "BRCore", std::move(brcoreObject));
        
        LOGI("BRCore JSI bindings installed successfully");
        LOGI("JSI Connection Successful");
    } catch (const std::exception& e) {
        LOGE("Failed to install BRCore JSI bindings: %s", e.what());
    }
}

} // namespace brcode
