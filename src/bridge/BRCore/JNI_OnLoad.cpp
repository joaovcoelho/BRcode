/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

#include <jni.h>
#include <fbjni/fbjni.h>
#include <ReactCommon/CallInvokerHolder.h>
#include <jsi/jsi.h>

// Forward declaration of our install function from BRCore.cpp
namespace brcode {
  void install(facebook::jsi::Runtime &jsiRuntime);
}

/**
 * JNI_OnLoad is called automatically by Android when System.loadLibrary("brcore") 
 * is executed in your BRCore.kt file.
 */
extern "C" JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM *vm, void *reserved) {
  return facebook::jni::initialize(vm, [] {
    // This is where we would register any JNI-specific classes if needed.
    // For a pure JSI module, the actual installation happens when the 
    // runtime is shared, but loading the library here initializes the NDK context.
  });
}

/**
 * This is a specialized bridge function that the Agent will help link 
 * to the React Native JSI Module registry.
 */
extern "C" JNIEXPORT void JNICALL
Java_com_brcode_bridge_BRCore_nativeInstall(JNIEnv *env, jobject clazz, jlong jsiPtr) {
  auto runtime = reinterpret_cast<facebook::jsi::Runtime *>(jsiPtr);
  if (runtime) {
    brcode::install(*runtime);
  }
}
