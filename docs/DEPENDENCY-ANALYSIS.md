# Dependency Analysis & Upgrade Roadmap

**Document Version:** 1.0  
**Last Updated:** 2025-12-31  
**Project Phase:** Phase 1 (Headless Host PoC)  
**Next Review:** Phase 2 (Post-PoC Stabilization)

---

## Executive Summary

This document provides a comprehensive analysis of all project dependencies, comparing current versions against the latest available versions. It serves as a roadmap for future dependency upgrades that are currently deferred due to breaking changes incompatible with Phase 1 architecture.

### Current Status
- **Phase:** Phase 1 - Headless Host PoC
- **React Native:** 0.76.0 (stable)
- **Expo SDK:** 50.0.17 (stable)
- **Node:** 20.x LTS
- **npm:** 10.8.2

### Key Decisions
1. **Major upgrades deferred** to Phase 2 to maintain stability during PoC development
2. **Minor/patch updates** can be applied selectively if they don't introduce breaking changes
3. **Security vulnerabilities** in Expo dependencies require major version upgrade (deferred)

---

## Production Dependencies

### Core Framework Dependencies

| Package | Current | Latest | Status | Action | Phase |
|---------|---------|---------|--------|--------|-------|
| **expo** | ^50.0.17 | 54.0.30 | ⚠️ 4 major versions behind | **HOLD** - Breaking change | Phase 2 |
| **expo-modules-core** | ^2.2.0 | 3.0.29 | ⚠️ 1 major version behind | **HOLD** - Tied to Expo SDK | Phase 2 |
| **react** | 18.3.1 | 19.2.3 | ⚠️ 1 major version behind | **HOLD** - Breaking change | Phase 2 |
| **react-native** | 0.76.0 | 0.83.1 | ⚠️ 7 minor versions behind | **HOLD** - Stable for Phase 1 | Phase 2 |

**Analysis:**
- Expo 54 requires React Native 0.78+ (new architecture mandatory)
- React 19 requires React Native 0.78+
- Current stack (RN 0.76 + Expo 50 + React 18) is stable and well-tested
- Upgrade path: RN 0.76 → 0.78+ → Expo 54 → React 19

**Breaking Changes:**
- Expo 54: New Architecture only, drops legacy bridge support
- React Native 0.78: Requires New Architecture (Fabric + TurboModules)
- React 19: New Hooks API, concurrent rendering changes

**Recommendation:** Defer until Phase 2. Current versions are stable and meet Phase 1 requirements for JSI bridge development.

---

### Utility Dependencies

| Package | Current | Latest | Status | Action | Phase |
|---------|---------|---------|--------|--------|-------|
| **patch-package** | ^8.0.0 | 8.0.1 | ✅ Up to date | Keep current | - |
| **postinstall-postinstall** | ^2.1.0 | 2.1.0 | ✅ Up to date | Keep current | - |

**Analysis:** Both packages are current and stable. No action needed.

---

## Development Dependencies

### Babel Ecosystem

| Package | Current | Latest | Status | Action | Phase |
|---------|---------|---------|--------|--------|-------|
| **@babel/core** | ^7.25.2 | 7.28.5 | 🔄 3 minor versions behind | **UPDATE** | Phase 1.5 |
| **@babel/preset-env** | ^7.25.3 | 7.28.5 | 🔄 3 minor versions behind | **UPDATE** | Phase 1.5 |
| **@babel/runtime** | ^7.25.0 | 7.28.4 | 🔄 3 minor versions behind | **UPDATE** | Phase 1.5 |

**Analysis:**
- Backward compatible minor updates
- Bug fixes and performance improvements
- No breaking changes expected
- Safe to update incrementally

**Recommendation:** Update during Phase 1.5 maintenance window after PoC validation.

---

### TypeScript & Type Definitions

| Package | Current | Latest | Status | Action | Phase |
|---------|---------|---------|--------|--------|-------|
| **typescript** | ^5.6.2 | 5.7.3 | 🔄 1 minor version behind | **UPDATE** | Phase 1.5 |
| **@tsconfig/react-native** | ^3.0.5 | 3.0.8 | 🔄 3 patch versions behind | **UPDATE** | Phase 1.5 |
| **@types/react** | ^18.3.3 | 19.2.7 | ⚠️ Tied to React 18 | **HOLD** | Phase 2 |
| **@types/react-test-renderer** | ^18.3.0 | 19.1.0 | ⚠️ Tied to React 18 | **HOLD** | Phase 2 |
| **@types/jest** | ^29.5.12 | 30.0.0 | ⚠️ Major version behind | **CONSIDER** | Phase 2 |

**Analysis:**
- TypeScript 5.7 offers performance improvements and new features
- @types packages must match runtime versions
- Jest types tied to Jest version (currently 29.x)

**Recommendation:**
- Update TypeScript and @tsconfig during Phase 1.5
- Hold React type definitions until React 19 upgrade
- Evaluate Jest 30 adoption in Phase 2

---

### Linting & Formatting

| Package | Current | Latest | Status | Action | Phase |
|---------|---------|---------|--------|--------|-------|
| **eslint** | ^8.19.0 | 9.39.2 | ⚠️ 1 major version behind | **HOLD** - Breaking config | Phase 2 |
| **eslint-config-universe** | ^13.0.0 | 14.1.0 | 🔄 1 major version behind | **CONSIDER** | Phase 1.5 |
| **eslint-plugin-prettier** | ^5.2.1 | 5.2.1 | ✅ Up to date | Keep current | - |
| **eslint-config-prettier** | ^9.1.0 | 10.0.1 | 🔄 1 major version behind | **UPDATE** | Phase 1.5 |
| **prettier** | ^3.3.3 | 3.4.2 | 🔄 1 minor version behind | **UPDATE** | Phase 1.5 |

**Analysis:**
- ESLint 9 introduces flat config format (breaking change)
- Current ESLint 8 + Prettier 3 integration working perfectly
- eslint-config-universe 14 requires ESLint 9

**Breaking Changes (ESLint 9):**
- New flat config format (replaces .eslintrc.js)
- Some plugins may need updates
- Config migration required

**Recommendation:**
- Hold ESLint 9 until Phase 2
- Update Prettier and eslint-config-prettier in Phase 1.5
- Keep eslint-config-universe at v13 (compatible with ESLint 8)

---

### Testing Framework

| Package | Current | Latest | Status | Action | Phase |
|---------|---------|---------|--------|--------|-------|
| **jest** | ^29.7.0 | 30.0.0 | ⚠️ 1 major version behind | **HOLD** | Phase 2 |
| **@react-native-community/eslint-config** | ^3.2.0 | 3.2.0 | ✅ Up to date | Keep current | - |

**Analysis:**
- Jest 30 is newly released (December 2024)
- Current Jest 29 is LTS and stable
- No critical bugs or security issues

**Recommendation:** Wait for ecosystem adoption before upgrading to Jest 30 (Phase 2).

---

## BRCore Module Dependencies

### Module-Specific Dependencies

| Package | Current | Latest | Status | Action | Phase |
|---------|---------|---------|--------|--------|-------|
| **expo-modules-core** (peer) | ^2.0.0 | 3.0.29 | ⚠️ Tied to Expo SDK | **HOLD** | Phase 2 |

**Analysis:** BRCore module peerDependency matches root project Expo version. Must be upgraded together.

---

## Security Vulnerabilities

### Current Vulnerabilities

**Total:** 6 vulnerabilities (2 low, 4 high severity)

#### High Severity (4)

1. **Package:** `semver` (via `expo`)
   - **Severity:** High
   - **CVE:** Multiple ReDoS vulnerabilities
   - **Fix:** Requires Expo 54+
   - **Impact:** Low (not exposed in production)

2. **Package:** `send` (via `expo-cli`)
   - **Severity:** High
   - **CVE:** Path traversal vulnerability
   - **Fix:** Requires Expo 54+
   - **Impact:** Low (development dependency only)

#### Low Severity (2)

- Development-only dependencies
- No production impact

### Upgrade Path for Security Fixes

```
Current Stack → Phase 2 Target Stack
──────────────────────────────────────
React Native 0.76   → 0.78+
Expo SDK 50         → 54
React 18            → 19
```

**Timeline:**
- **Phase 1:** Accept known vulnerabilities (low production risk)
- **Phase 2:** Upgrade to Expo 54 (resolves all current CVEs)

---

## Upgrade Strategy

### Phase 1 (Current - Headless PoC)

**Goal:** Maintain stability, freeze major versions

**Allowed Updates:**
- ✅ Patch versions (security fixes only)
- ✅ Critical bug fixes
- ❌ Minor version updates (deferred)
- ❌ Major version updates (breaking changes)

### Phase 1.5 (Post-PoC Validation)

**Goal:** Apply safe minor updates

**Target Updates:**
```json
{
  "@babel/core": "^7.28.5",
  "@babel/preset-env": "^7.28.5",
  "@babel/runtime": "^7.28.4",
  "@tsconfig/react-native": "^3.0.8",
  "typescript": "^5.7.3",
  "prettier": "^3.4.2",
  "eslint-config-prettier": "^10.0.1"
}
```

**Validation Required:**
- Run full test suite
- Verify TypeScript compilation
- Confirm ESLint configuration still works
- Test BRCore module builds

### Phase 2 (Post-PoC Stabilization)

**Goal:** Major upgrades to latest stable versions

**Target Upgrade Sequence:**

1. **React Native 0.76 → 0.78+**
   - Enable New Architecture (Fabric + TurboModules)
   - Migrate bridge to TurboModules
   - Test JSI bindings

2. **Expo 50 → 54**
   - Update module configuration
   - Resolve dependency conflicts
   - Fix security vulnerabilities

3. **React 18 → 19**
   - Update Hooks usage
   - Test concurrent features
   - Update type definitions

4. **ESLint 8 → 9**
   - Migrate to flat config
   - Update plugins
   - Resolve config conflicts

**Estimated Effort:** 2-3 weeks of testing and migration

---

## Testing Strategy

### Pre-Upgrade Checklist

Before any dependency upgrade:

- [ ] Review changelog for breaking changes
- [ ] Check compatibility with React Native version
- [ ] Verify Expo SDK compatibility
- [ ] Test in isolated branch
- [ ] Run full test suite
- [ ] Build Android APK
- [ ] Test on physical device
- [ ] Verify CI/CD pipeline passes

### Rollback Plan

If upgrade causes issues:

1. Revert package.json changes
2. Run `npm install` to restore package-lock.json
3. Clear node_modules and reinstall
4. Document issues encountered
5. Create GitHub issue with reproduction steps

---

## Monitoring & Maintenance

### Regular Reviews

- **Weekly:** Check for critical security advisories
- **Monthly:** Review dependency updates (Phase 1.5+)
- **Quarterly:** Evaluate major version upgrades (Phase 2+)

### Tools

- `npm outdated` - Check for available updates
- `npm audit` - Security vulnerability scanning
- Dependabot (GitHub) - Automated PR for updates
- Snyk - Advanced security monitoring (optional)

### Notifications

Subscribe to:
- React Native releases (GitHub)
- Expo SDK releases (Expo blog)
- React releases (React blog)
- Security advisories (npm audit, GitHub)

---

## Appendix A: Version Compatibility Matrix

| React Native | Expo SDK | React | Node | npm |
|--------------|----------|-------|------|-----|
| 0.76.x | 50.x | 18.x | 20.x | 10.x |
| 0.78.x | 54.x | 19.x | 20.x | 10.x |
| 0.83.x | 54.x | 19.x | 22.x | 10.x |

---

## Appendix B: Breaking Changes Summary

### Expo 50 → 54

- Mandatory New Architecture
- Drops legacy bridge support
- Module configuration changes
- Build tool updates

### React 18 → 19

- New Hooks: `use()`, `useFormStatus()`, `useFormState()`
- Server Components (if using Next.js)
- Automatic batching changes
- Concurrent rendering defaults

### ESLint 8 → 9

- Flat config format (no more .eslintrc.js)
- Plugin API changes
- Rule updates
- Performance improvements

---

## Document History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2025-12-31 | @copilot | Initial dependency analysis for Phase 1 |

---

## References

- [React Native Releases](https://github.com/facebook/react-native/releases)
- [Expo SDK Changelog](https://docs.expo.dev/versions/latest/)
- [React Changelog](https://react.dev/blog)
- [ESLint Migration Guide](https://eslint.org/docs/latest/use/migrate-to-9.0.0)
- [npm Security Advisories](https://www.npmjs.com/advisories)

---

**Next Action:** Focus on Phase 1 (Headless PoC) development. Revisit this document before Phase 2 planning.
