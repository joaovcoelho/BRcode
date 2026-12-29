# Developer setup (macOS)

1. Node.js `>= 22.13.0`
2. JDK 17 (`brew install openjdk@17`) and `JAVA_HOME`
3. Android Studio or command-line SDK: platform 37, build-tools 37, NDK `27.1.12297006`, CMake `3.30.5`, emulator API 34+
4. `ANDROID_HOME` pointing at the SDK
5. `npm install && npm run copy-monaco && npm run android`

Debug APK: `cd android && ./gradlew :app:assembleDebug` → `android/app/build/outputs/apk/debug/app-debug.apk`
