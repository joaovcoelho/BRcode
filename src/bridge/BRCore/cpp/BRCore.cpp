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
        // Create a HeadlessHost object with a start() method
        auto headlessHost = Object(runtime);
        
        // Define the start() function
        auto startFunction = Function::createFromHostFunction(
            runtime,
            PropNameID::forAscii(runtime, "start"),
            0,
            [](Runtime& rt, const Value& thisValue, const Value* args, size_t count) -> Value {
                LOGI("JSI Connection Successful - HeadlessHost.start() called");
                return Value::undefined();
            }
        );
        
        headlessHost.setProperty(runtime, "start", std::move(startFunction));
        
        // Install HeadlessHost to global object
        runtime.global().setProperty(runtime, "HeadlessHost", std::move(headlessHost));
        
        LOGI("BRCore JSI bindings installed successfully");
        LOGI("JSI Connection Successful");
    } catch (const std::exception& e) {
        LOGE("Failed to install BRCore JSI bindings: %s", e.what());
    }
}

} // namespace brcode
