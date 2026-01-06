/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

#include <jni.h>
#include <jsi/jsi.h>
#include <android/log.h>
#include <string>

#define LOG_TAG "BRCore-JNI"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, LOG_TAG, __VA_ARGS__)

using namespace facebook::jsi;

// Declare the installer function from BRCore.cpp
namespace brcode {
    void install(Runtime& runtime);
}

extern "C" JNIEXPORT void JNICALL
Java_com_brcode_bridge_BRCore_nativeInstall(
    JNIEnv* env,
    jobject thiz,
    jlong jsiRuntimePointer,
    jlong jsCallInvokerPointer
) {
    LOGI("nativeInstall called from JNI");
    
    // Safety check for null pointer
    if (jsiRuntimePointer == 0) {
        return;
    }

    // Cast the raw pointer to a JSI Runtime
    auto runtime = reinterpret_cast<Runtime*>(jsiRuntimePointer);

    // Call the installation logic
    brcode::install(*runtime);
    
    LOGI("BRCore bindings installed successfully.");
}

JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM* vm, void* reserved) {
    return JNI_VERSION_1_6;
}
