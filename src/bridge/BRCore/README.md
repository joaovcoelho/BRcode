# BRCore

Core bridge module for BRcode native bindings.

## Overview

BRCore is a local Expo module that provides the native bridge layer for BRcode. It enables high-performance communication between the React Native UI layer and native Android/iOS functionality using JSI (JavaScript Interface).

## Package Information

- **Package Name**: `brcore`
- **Version**: v1.107.1-r1
- **Android Package**: `com.brcode.bridge`
- **License**: BSL 1.1

## Architecture

This module follows the Expo Modules API architecture:

- **TypeScript Interface** (`src/`): Defines the JavaScript API surface
- **Android Implementation** (`android/`): Kotlin-based native module for Android
- **iOS Implementation** (`ios/`): Swift-based native module for iOS
- **Web Fallback** (`*.web.ts`): Web platform compatibility layer

## Integration

As a local Expo module, BRCore is automatically linked through Expo's autolinking mechanism. The module is located in the `modules` directory structure as per Expo's local module conventions.

## Development

### Building

```bash
npm run build
```

### Linting

```bash
npm run lint
```

### Cleaning

```bash
npm run clean
```

## Documentation

For more information about Expo Modules API, visit:
- [Expo Modules API Documentation](https://docs.expo.dev/modules/module-api)
- [Creating Expo Modules](https://docs.expo.dev/modules/overview)
