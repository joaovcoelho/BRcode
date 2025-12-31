# Technical Design Document (TDD)

The Technical Design Document for BRcode is now available in the repository at:
**[`TDD - BRcode.pdf`](./TDD%20-%20BRcode.pdf)**

## About the TDD

The TDD outlines:
- Project architecture and design decisions
- Headless Core architecture specifications
- Phase 1 (Headless Host PoC) implementation details
- JSI bridge requirements and specifications
- Versioning strategy (Hybrid Format: `v{VSCODE_VERSION}.{PATCH}-r{REVISION}`)
- Integration with VS Code vendor code
- Native bridge architecture and C++ JSI bindings

## Why PDF Format?

The TDD is maintained as a PDF to:
1. **Preserve formatting and visual hierarchy** - Complex architecture diagrams, tables, and layouts remain intact
2. **Maintain formality** - Professional document presentation for stakeholders
3. **Ensure consistency** - PDF guarantees the same viewing experience across all platforms
4. **Enhance readability** - Optimized typography and layout for human consumption
5. **Simplify distribution** - Single file that can be easily shared and reviewed offline

## Usage

When making architectural decisions or implementing features:
1. **Consult the TDD first** - It is the primary source of truth
2. Refer to `docs/ARCHITECTURE.md` for implementation-specific guidelines
3. Follow `copilot-instructions.md` for development standards

## Updating the TDD

When the TDD needs updates:
1. Update the source document (maintain professional formatting)
2. Export as PDF with filename: `TDD - BRcode.pdf`
3. Replace the file in the repository root
4. Document changes in commit message
