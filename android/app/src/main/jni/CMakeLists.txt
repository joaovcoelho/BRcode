cmake_minimum_required(VERSION 3.13)

project(appmodules)

include(${REACT_ANDROID_DIR}/cmake-utils/ReactNative-application.cmake)

target_sources(${CMAKE_PROJECT_NAME} PRIVATE ../../../../../shared/NativeBRCore.cpp)
target_include_directories(${CMAKE_PROJECT_NAME} PUBLIC ../../../../../shared)
# PTY JNI (com.brcode.app.Pty), loaded with appmodules.
target_sources(${CMAKE_PROJECT_NAME} PRIVATE pty.cpp)

# libtermux.so, the native half of the Termux terminal-emulator classes (com.termux.terminal.JNI), built
# here because the one in its AAR is aligned for 4 KB pages (app/build.gradle leaves the AAR's out).
# termux/termux.c is terminal-emulator/src/main/jni/termux.c of github.com/termux/termux-app at v0.118.3
# (commit 5b657c6adf4304e5198951ce815fe0205dcac29c), unmodified, Apache-2.0. Flags as upstream's.
file(SHA256 ${CMAKE_CURRENT_SOURCE_DIR}/termux/termux.c TERMUX_C_SHA256)
if(NOT TERMUX_C_SHA256 STREQUAL "af9485e2f170eb91b5c5594063190727fd5d4b7932a30e32349c6fdea0b7eee5")
  message(FATAL_ERROR "termux.c differs from the pinned upstream file")
endif()
add_library(termux SHARED termux/termux.c)
target_compile_options(termux PRIVATE -std=c11 -Wall -Wextra -Werror -Os -fno-stack-protector)
target_link_options(termux PRIVATE -Wl,--gc-sections -Wl,-z,max-page-size=16384)
