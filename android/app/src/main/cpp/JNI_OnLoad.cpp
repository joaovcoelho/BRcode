/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

#include <jni.h>
#include <jsi/jsi.h>
#include <android/log.h>
#include <ReactCommon/CallInvokerHolder.h>
#include <string>

#define LOG_TAG "BRCore-JNI"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, LOG_TAG, __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, LOG_TAG, __VA_ARGS__)

using namespace facebook::jsi;
using namespace facebook::react;

namespace brcode {
    extern void install(Runtime& runtime);
}

/**
 * JNI method to install JSI bindings.
 * Called from Kotlin/Java when the JS Runtime is available.
 * 
 * @param jsiRuntimePointer Pointer to the JSI Runtime
 * @param jsCallInvokerPointer Pointer to the CallInvoker (reserved for future use)
 *                             Currently unused but kept for API compatibility and
 *                             future enhancements (e.g., asynchronous callbacks from
 *                             native threads to JS via CallInvoker).
 */
extern "C" JNIEXPORT void JNICALL
Java_com_brcode_bridge_BRCore_nativeInstall(
    JNIEnv* env,
    jobject thiz,
    jlong jsiRuntimePointer,
    jlong jsCallInvokerPointer
) {
    LOGI("nativeInstall called from JNI");
    
    // jsCallInvokerPointer is intentionally unused in Phase 1.
    // It is reserved for passing a CallInvoker from the Java/Kotlin layer
    // into C++ when asynchronous callbacks are implemented.
    (void) jsCallInvokerPointer;
    
    if (jsiRuntimePointer == 0) {
        LOGE(
            "JSI Runtime pointer is null (jsiRuntimePointer=%lld, jsCallInvokerPointer=%lld)",
            static_cast<long long>(jsiRuntimePointer),
            static_cast<long long>(jsCallInvokerPointer)
        );
        return;
    }
    
    try {
        // Get the JSI Runtime from the pointer
        auto runtime = reinterpret_cast<Runtime*>(jsiRuntimePointer);
        
        // Install the JSI bindings
        brcode::install(*runtime);
        
        LOGI("BRCore JSI bindings installed via JNI");
    } catch (const std::exception& e) {
        LOGE("Exception in nativeInstall: %s", e.what());
    }
}

/**
 * JNI_OnLoad is called when the native library is loaded.
 * This is the entry point for the native module.
 */
JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM* vm, void* reserved) {
    LOGI("BRCore native library loaded - JNI_OnLoad called");
    return JNI_VERSION_1_6;
}
