# BRcode Architecture Reference Document

## 1. Executive Summary
BRcode (Bus Reinforced Development) is a high-performance, native Android port of Visual Studio Code. Unlike the standard desktop version, which relies on the Electron framework (Node.js + Chromium), BRcode implements a **Headless Core Architecture** that decouples the IDE's business logic from its presentation layer.

## 2. System Architecture: The Headless Core Model
The system is divided into three distinct execution environments to ensure maximum performance and system integration on ARM64 mobile devices.



### A. Core Logic Layer (Background Thread)
Derived from the `microsoft/vscode` upstream, this layer runs the internal services of the IDE.
- **Environment:** Node.js-compatible mobile runtime (Hermes/V8).
- **Responsibilities:** Extension Host management, Language Server Protocol (LSP) coordination, Search indexing, and Debugger state.
- **Standard:** Must remain agnostic of the Android UI.

### B. UI Layer (Native Main Thread)
Built with **React Native (New Architecture - Fabric)**.
- **Responsibilities:** Rendering the "Chrome" (Sidebars, Command Palette, Activity Bar, Popups) using 100% native components for 60fps fluidity.
- **Editor Engine:** The Monaco Editor is hosted in a highly optimized, hardware-accelerated WebView, as it is the only viable engine for complex syntax highlighting and multi-cursor support.

### C. Native Integration Layer (C++/Java/Kotlin)
Acts as the "Operating System" for the Headless Core.
- **Communication:** Uses **JSI (JavaScript Interface)** for synchronous, low-latency communication between the Core and Native modules.
- **Storage:** Implements a custom `FileSystemProvider` to bridge VS Code's expectations with Android's **Storage Access Framework (SAF)**.

---

## 3. Tech Stack Specifications
- **Framework:** React Native 0.76+ (Hermes Engine).
- **Language:** TypeScript (Strict Mode) for logic; C++ for JSI bindings; Kotlin for Android System APIs.
- **Architecture:** Fabric (UI) and TurboModules (Native Modules).
- **Terminal:** Native PTY (Pseudo-Terminal) emulation using pre-compiled ARM64 binaries (Bash, Python, Git).

---

## 4. Key Engineering Patterns

### 4.1. Dependency Injection & Service Overrides
To maintain an "Immutable Upstream" (not modifying the original VS Code source), we utilize the VS Code `InstantiationService`.

1. **Target:** Identify an internal interface (e.g., `IFileService`).
2. **Implementation:** Create `AndroidFileService.ts` in `src/services/`.
3. **Injection:** During the workbench bootstrap, we override the default service with our Android-specific adapter.

### 4.2. The Adapter Pattern (File System)
Android’s Scoped Storage prevents direct `fs` calls.
- **Adapter:** Translates VS Code's URI-based file calls into Android `ContentResolver` calls.
- **Performance:** Small metadata calls are synchronous via JSI; large file streams are handled via asynchronous TurboModules.



---

## 5. Security & Licensing
- **License:** Business Source License 1.1 (BSL 1.1).
- **Core Dependencies:** Components in `vendor/vscode` remain under the MIT License.
- **Revenue Gate:** Production use by entities with >$5M USD annual gross revenue requires a commercial OEM license.
- **Change Date:** Each version converts to Apache 2.0 after 4 years.

---

## 6. Development Workflow
1. **Upstream Updates:** Periodically fetch from `microsoft/vscode` into the `vendor/` submodule.
2. **Patching:** If a feature cannot be injected via API, use `patch-package` to generate a `.patch` file in the `patches/` directory.
3. **Build Pipeline:**
   - **CI:** GitHub Actions validates TypeScript types and linting.
   - **CD:** Fastlane automates the APK signing and deployment to GitHub Releases upon Git Tagging.

---

## 7. Data Flow Diagram (File Opening)
```mermaid
sequenceDiagram
    participant UI as React Native UI
    participant Core as VS Code Core
    participant Adapter as AndroidFileService
    participant Native as Android OS (SAF)

    UI->>Core: Request Open File
    Core->>Adapter: IFileService.readFile(uri)
    Adapter->>Native: JSI call: readContent(path)
    Native-->>Adapter: Return Buffer/Blob
    Adapter-->>Core: Return FileContent
    Core-->>UI: Update Monaco Editor State
