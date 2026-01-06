cmake_minimum_required(VERSION 3.18.0)
project(BRCore)

# Force C++17 Standard
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

message(STATUS "Configuring BRCore with C++17 Standard")

# Load React Native Prefab
find_package(ReactAndroid REQUIRED CONFIG)

# Define Library
add_library(BRCore SHARED
    BRCore.cpp
    JNI_OnLoad.cpp
)

# Link Libraries
# NOTE: Removed fbjni for Phase 1 stability.
target_link_libraries(BRCore
    ReactAndroid::jsi
    ReactAndroid::reactnative
    android
    log
)
