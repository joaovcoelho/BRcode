# BRcode Style Guide & Coding Standards

This document defines the coding standards, patterns, and quality requirements for all contributors and AI Agents working on the **BRcode** project. Strict adherence is required to ensure long-term maintainability and high performance on mobile devices.

---

## 1. Required License Header
All new source code files (`.ts`, `.tsx`, `.cpp`, `.h`, `.kt`, `.java`) created within the `src/` and `android/` directories must begin with the following header:

```typescript
/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */
```


## 2. Language & Framework Standards
### 2.1. TypeScript (Strict Mode)
 * No any: The use of any is strictly prohibited. Use unknown with type guards or define explicit interfaces.
 * Interfaces vs. Types: Use interface for public-facing APIs and Service definitions. Use type for unions, intersections, and simple data structures.
 * Strict Null Checks: Always handle null and undefined cases explicitly.
2.2. React Native (New Architecture)
 * Functional Components: Only use functional components with Hooks. Class components are forbidden.
 * Fabric & TurboModules: Always optimize for the New Architecture. When creating native modules, use TurboModules to ensure JSI compatibility.
 * Avoid the Bridge: Never serialize large amounts of data through the legacy asynchronous bridge. Use JSI for synchronous data access.

## 3. Naming Conventions
### 3.1. Files and Directories
 * UI Components: PascalCase.tsx (e.g., SidebarContainer.tsx).
 * Logic/Services: PascalCase.ts (e.g., AndroidFileSystemProvider.ts).
 * Utility Hooks: camelCase.ts starting with use (e.g., useFileSystem.ts).
 * Directories: kebab-case (e.g., src/ui-elements/).
### 3.2. Variables and Functions
 * Variables/Functions: camelCase.
 * Constants: UPPER_SNAKE_CASE.
 * Private Properties: Prefix with an underscore _variableName for internal service properties.

## 4. Architectural Patterns
### 4.1. Decoupling
 * UI Independence: UI components must not import VS Code internal types directly. Use an abstraction layer.
 * Service Injection: Always use the Dependency Injection pattern. Services should be defined by an interface and injected at runtime.
### 4.2. Clean Code & SOLID
 * Single Responsibility: A component should do one thing. If a service handles both File I/O and Network, split it.
 * Immutability: Treat state as immutable. Use readonly for array and object properties where applicable.

## 5. Performance Standards
 * Memoization: Use React.memo, useCallback, and useMemo strategically to prevent unnecessary re-renders in the Editor view.
 * Expensive Operations: Any calculation taking >16ms must be moved to a Background Worker or implemented in C++ via JSI.
 * Lists: Always use optimized components (like FlashList) for file explorers and large trees.

## 6. Documentation & Comments
 * JSDoc: Every exported function, interface, and class must have a JSDoc block explaining purpose, params, and return types.
 * The "Why", not the "What": Use comments to explain why a specific complex logic or workaround (especially VS Code patches) was necessary.

## 7. Quality Control
 * Atomic Commits: Each commit should represent a single logical change.
 * Pull Requests: PRs must include a technical summary. If the change is visual, a Screenshot or GIF is mandatory.
 * Linting: Code must pass ESLint and Prettier checks before being pushed.
> Note: Failure to comply with these standards will result in automatic PR rejection by the Review Agent.
> 

