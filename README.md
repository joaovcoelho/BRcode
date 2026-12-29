# BRcode
### Bus Reinforced Development

> **"Development reinforced by the reality of metropolitan commuting."**

---

### English
The **BRcode** project (*BUS Reinforced development*) literally stands for "development reinforced by bus travel". This nomenclature reflects the critical mission of improving the mobile software development experience for people who are constantly commuting in large metropolises.

The central objective is to democratize access to the robustness of a modern IDE on mobile devices—which already possess full hardware capacity to offer an excellent development experience—to everyone who needs it, for whatever reason.

### Português
O projeto **BRcode** (*Bus Reinforced development*) significa, literalmente, "Desenvolvimento reforçado por ônibus". Esta nomenclatura reflete a missão crítica de melhorar a experiência de desenvolvimento de software em ambiente mobile para pessoas que estão, constantemente, em deslocamento em grandes metrópoles.

O objetivo central é democratizar o acesso à robustez de uma IDE moderna em dispositivos móveis — que já possuem plena capacidade de hardware para oferecer uma excelente experiência de desenvolvimento — a todos que dela precisem, por quaisquer razões que sejam.

---

## Documentation
For a deep dive into the engineering decisions and architecture:
**[Read the full Technical Design Document (PDF)](./TDD%20-%20BRcode.pdf)**

---

## Previews

Pictures open as pictures. For Markdown and HTML, tap **Preview** to see the page. **Source** shows the text of a page or of an SVG.

| File | What you see |
|---|---|
| Markdown | The formatted page |
| HTML | The page, with its styles and pictures from the opened folder |
| SVG, PNG, JPEG, GIF, WebP, BMP, ICO, AVIF | The picture, with zoom |

**Scripts of an HTML page are off** until you tap "Allow..." for that file. An allowed page can read the files of the opened folder and send them to the internet, so allow only pages you trust: you are responsible for what they do. The permission stays when the file changes. Take it back above the page, or in Settings under "HTML Preview".

**For agents and scripts:** `brcode preview <file.html>` opens the page in BRcode from a terminal. It cannot give the permission.

| Exit code | Meaning |
|---|---|
| 0 | The page is open and complete |
| 3 | The page is open and its scripts are off; the message says what the user must tap |
| 1 | The page is not open; the message says why |
| 2 | No file was named |

What else agents should know about the phone is in the [agents' guide](./docs/guide/GUIDE.md), which BRcode installs for them and shows under Help > Documentation.

---

## Technical Architecture
BRcode utilizes a **Headless Core Architecture** to overcome the limitations of mobile environments, decoupling the VS Code logic from Electron.



* **Core Layer:** The VS Code business logic runs in a background thread.
* **UI Layer:** A Native Android interface built with **React Native (Fabric)**.
* **JSI Bridge:** High-performance synchronous communication between logic and native modules.

---

## Project Roadmap & Status
Current development progress:

- [x] Technical Design Document (TDD) completed
- [x] Governance and AI Coding Instructions established
- [x] Repository structure and CI/CD pipelines initialized
- [x] **MVP host:** Bare RN 0.87, C++ TurboModule ping, SAF folder, Monaco edit/save (Android)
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

Not shipping yet: the vendor VS Code extension host (in progress), a full-screen terminal renderer and iOS. The terminal runs a real PTY shell with bundled Node, Python and git.

---

## No warranty, use at your own risk

BRcode is an evolving open-source project provided **"as is", with no warranty of any kind**. The authors and contributors accept **no liability** for any damage, including loss of data, code or credentials, arising from its use. Using BRcode means accepting the [Terms of Use](./TERMS.md), which the app also asks for on first launch.

**Extensions and third-party code are your sole responsibility.** Extensions, packages, scripts and AI agents you install run with the same access BRcode has, including your opened folders and the network. Install only from sources you trust, and stay informed even about extensions you know: a trusted extension can be compromised in an update (a supply-chain attack). The authors of BRcode do not review or endorse third-party extensions and have no liability for what they do.

---

## Licensing (BSL 1.1)
BRcode is licensed under the **Business Source License 1.1 (BSL 1.1)**.

* **Free for Non-Production:** Students, hobbyists, and personal use.
* **Free for Small Business:** Entities with **< $5M USD** annual revenue.
* **Commercial License Required:** Entities with **> $5M USD** annual revenue.
* **Future Open Source:** Converts to **Apache 2.0** after 4 years.

### Source Code Header
Every new file in this repository must include the following header:

```typescript
/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */
