cmake_minimum_required(VERSION 3.18.0)

project(BRCore)

# Load React Native (Prefab)
find_package(ReactAndroid REQUIRED CONFIG)

# Define the library
add_library(BRCore SHARED
    # List your source files here. 
    # (Assuming BRCore.cpp is the main file copied from the step above)
    BRCore.cpp
    JNI_OnLoad.cpp
)

# Link dependencies
target_link_libraries(BRCore
    ReactAndroid::jsi
    ReactAndroid::react_ndk_modules_headers
    android
    log
)
