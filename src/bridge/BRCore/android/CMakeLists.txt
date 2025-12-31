# Copyright (c) 2025 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file for details.

cmake_minimum_required(VERSION 3.18.1)

project(brcore)

# Set C++ standard
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_VERBOSE_MAKEFILE ON)

# Find required packages
find_package(ReactAndroid REQUIRED CONFIG)
find_package(fbjni REQUIRED CONFIG)

# Add source files
add_library(
    ${CMAKE_PROJECT_NAME}
    SHARED
    ../cpp/BRCore.cpp
    ../cpp/JNI_OnLoad.cpp
)

# Include directories
target_include_directories(
    ${CMAKE_PROJECT_NAME}
    PRIVATE
    "../cpp"
)

# Link libraries
target_link_libraries(
    ${CMAKE_PROJECT_NAME}
    ReactAndroid::jsi
    ReactAndroid::reactnativejni
    fbjni::fbjni
    android
    log
)
