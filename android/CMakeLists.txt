# Copyright (c) 2025 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file for details.

cmake_minimum_required(VERSION 3.22.1)

# Define the library name (Must match what we load in Kotlin)
project(BRCore)

# 1. Setup React Native & JSI Dependencies
# We locate the prebuilt React Native libraries (Hermes, JSI, ReactCommon)
file(GLOB_RECURSE PREBUILT_native_modules "${ANDROID_APP_ROOT_DIR}/../node_modules/react-native/android")

find_library(log-lib log)
find_library(android-lib android)

# 2. Define our Source Files
# This points to the C++ file we will create in 'cpp/BRCore.cpp'
add_library(
        brcore
        SHARED
        ../cpp/BRCore.cpp
)

# 3. Include Directories
# Tells the compiler where to find JSI headers
target_include_directories(
        brcore PRIVATE
        ../cpp
        ${ANDROID_APP_ROOT_DIR}/../node_modules/react-native/ReactCommon
        ${ANDROID_APP_ROOT_DIR}/../node_modules/react-native/ReactCommon/jsi
)

# 4. Link Libraries
# Links our bridge against the Android logs and the JSI engine
target_link_libraries(
        brcore
        ${log-lib}
        ${android-lib}
        # In the New Architecture, JSI symbols are often provided by the host app
        # or linked explicitly depending on the React Native version (0.76+).
)
