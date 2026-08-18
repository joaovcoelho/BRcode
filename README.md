# 🚌 BRcode
### Bus Reinforced Development

> **"Development reinforced by the reality of metropolitan commuting."**

---

### 🇬🇧 English Description
The **BRcode** project (*BUS Reinforced development*) literally stands for "development reinforced by bus travel". This nomenclature reflects the critical mission of improving the mobile software development experience for people who are constantly commuting in large metropolises.

The central objective is to democratize access to the robustness of a modern IDE on mobile devices—which already possess full hardware capacity to offer an excellent development experience—to everyone who needs it, for whatever reason.

### 🇧🇷 Descrição em Português
O projeto **BRcode** (*Bus Reinforced development*) significa, literalmente, "Desenvolvimento reforçado por ônibus". Esta nomenclatura reflete a missão crítica de melhorar a experiência de desenvolvimento de software em ambiente mobile para pessoas que estão, constantemente, em deslocamento em grandes metrópoles.

O objetivo central é democratizar o acesso à robustez de uma IDE moderna em dispositivos móveis — que já possuem plena capacidade de hardware para oferecer uma excelente experiência de desenvolvimento — a todos que dela precisem, por quaisquer razões que sejam.

---

## 📄 Documentation
For a deep dive into the engineering decisions and architecture:
👉 **[Read the full Technical Design Document (PDF)](./TDD%20-%20BRcode.pdf)**

---

## 🏗️ Technical Architecture
BRcode utilizes a **Headless Core Architecture** to overcome the limitations of mobile environments, decoupling the VS Code logic from Electron.



* **🧠 Core Layer:** The VS Code business logic runs in a background thread.
* **📱 UI Layer:** A Native Android interface built with **React Native (Fabric)**.
* **⚡ JSI Bridge:** High-performance synchronous communication between logic and native modules.

---

## 🗺️ Project Roadmap & Status
Current development progress:

- [x] 📝 Technical Design Document (TDD) completed
- [x] ⚖️ Governance and AI Coding Instructions established
- [x] 🛠️ Repository structure and CI/CD pipelines initialized
- [x] 🧪 **MVP host:** Bare RN 0.87, C++ TurboModule ping, SAF folder, Monaco edit/save (Android)
- [x] **Portrait chrome:** burger file tree, syntax highlighting, command menu, in-app terminal probe
- [x] **Mobile IDE slice:** resume last folder, tabs, command palette, quick open, find, status bar
- [x] **Editor power tools:** search in files, go to line, replace, word wrap, font size
- [x] Palette / quick open / search dismiss on outside tap, Escape, and back
- [ ] Git, debugger, Extension Host, Termux/PTY, iOS — later

---

## Developer setup (macOS)

1. Node.js `>= 22.13.0`
2. JDK 17 (`brew install openjdk@17`) and `JAVA_HOME`
3. Android Studio or command-line SDK: platform 37, build-tools 37, NDK `27.1.12297006`, CMake `3.30.5`, emulator API 34+
4. `ANDROID_HOME` pointing at the SDK
5. `npm install && npm run copy-monaco && npm run android`

Debug APK: `cd android && ./gradlew :app:assembleDebug` → `android/app/build/outputs/apk/debug/app-debug.apk`

Out of current shipping: VS Code Extension Host, native PTY/Termux, iOS. The in-app terminal is a `sh -c` probe, not Termux.

---

## 📜 Licensing (BSL 1.1)
BRcode is licensed under the **Business Source License 1.1 (BSL 1.1)**.

* ✅ **Free for Non-Production:** Students, hobbyists, and personal use.
* ✅ **Free for Small Business:** Entities with **< $5M USD** annual revenue.
* 💰 **Commercial License Required:** Entities with **> $5M USD** annual revenue.
* 🔓 **Future Open Source:** Converts to **Apache 2.0** after 4 years.

### Source Code Header
Every new file in this repository must include the following header:

```typescript
/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */
