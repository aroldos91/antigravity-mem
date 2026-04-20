# Contributing to Antigravity Mem

Thank you for your interest in contributing to Antigravity Mem! This document provides guidelines and information to help you contribute effectively.

## 📋 Table of Contents

- [Code of Conduct](#code-of-conduct)
- [Getting Started](#getting-started)
- [Development Setup](#development-setup)
- [How to Contribute](#how-to-contribute)
- [Pull Request Process](#pull-request-process)
- [Coding Standards](#coding-standards)
- [Architecture Guide](#architecture-guide)
- [Reporting Bugs](#reporting-bugs)
- [Suggesting Features](#suggesting-features)

## Code of Conduct

This project follows the [Contributor Covenant Code of Conduct](CODE_OF_CONDUCT.md). By participating, you are expected to uphold this code. Please report unacceptable behavior by opening an issue.

## Getting Started

### Prerequisites

- **Node.js 20+** — We use ESM modules and modern APIs
- **Git** — For version control
- **Antigravity IDE** (optional) — For testing MCP integration

### Development Setup

```bash
# 1. Fork and clone
git clone https://github.com/<your-username>/antigravity-mem.git
cd antigravity-mem

# 2. Install dependencies
npm install

# 3. Run a scan to populate test data
npx tsx src/cli/index.ts scan

# 4. Start the dev server
npx tsx src/cli/index.ts serve
# Open http://localhost:37888
```

### Verify your setup

```bash
# Run a search to confirm everything works
npx tsx src/cli/index.ts search "test"

# Check database status
npx tsx src/cli/index.ts status
```

## How to Contribute

### 🐛 Bug Fixes

1. Check existing [issues](https://github.com/aroldos91/antigravity-mem/issues) first
2. Create a branch: `git checkout -b fix/description-of-fix`
3. Make your fix with tests if applicable
4. Submit a PR referencing the issue

### ✨ New Features

1. Open an issue first to discuss the feature
2. Wait for approval from maintainers
3. Create a branch: `git checkout -b feature/feature-name`
4. Implement with documentation
5. Submit a PR

### 📖 Documentation

Documentation improvements are always welcome! No issue needed — just submit a PR.

### 🌍 Translations

We'd love help translating the web viewer UI and documentation.

## Pull Request Process

1. **Branch naming**: Use `feature/`, `fix/`, `docs/`, or `refactor/` prefixes
2. **Commit messages**: Use clear, descriptive messages in present tense
   - ✅ `Add file watcher for real-time scanning`
   - ✅ `Fix project detection regex for nested paths`
   - ❌ `Fixed stuff`
3. **Description**: Explain what the PR does and why
4. **Testing**: Verify your changes work:
   - Run `npx tsx src/cli/index.ts scan` to test scanning
   - Run `npx tsx src/cli/index.ts search "your feature"` to test search
   - Start the web viewer and verify the UI
5. **Review**: A maintainer will review your PR. Be open to feedback.

## Coding Standards

### TypeScript

- Use TypeScript for all source files in `src/`
- Define types in `src/types.ts` for shared interfaces
- Use `import type` for type-only imports
- Prefer `const` over `let`, avoid `var`
- Use async/await over raw Promises

### Code Style

- Use 2-space indentation
- Use single quotes for strings
- Add JSDoc comments for public functions
- Use descriptive variable names
- Keep functions focused and small

### File Organization

```
src/
├── types.ts          # Shared type definitions (modify first)
├── config.ts         # Configuration (rarely changes)
├── database.ts       # Database operations (sql.js)
├── extractor.ts      # Artifact parsing (most contributions here)
├── compressor.ts     # Text compression
├── scanner.ts        # File discovery
├── cli/index.ts      # CLI commands
├── mcp/server.ts     # MCP tool definitions
└── web/
    ├── server.ts     # Express routes
    └── public/       # Frontend (vanilla HTML/CSS/JS)
```

## Architecture Guide

### Adding a New Observation Type

1. Add the type to `ObservationType` union in `src/types.ts`
2. Add extraction logic in `src/extractor.ts` (create a new `extractFrom*` function)
3. Add an icon mapping in `src/scanner.ts` (`getTypeIcon`)
4. Add CSS badge styling in `src/web/public/style.css`
5. Add icon mapping in `src/web/public/app.js` (`typeIcon` function)

### Adding a New MCP Tool

1. Add the tool definition in `ListToolsRequestSchema` handler in `src/mcp/server.ts`
2. Add the handler case in `CallToolRequestSchema` handler
3. Add corresponding database method in `src/database.ts` if needed
4. Document the tool in `README.md`

### Adding a New API Endpoint

1. Add the route in `src/web/server.ts`
2. Add frontend consumption in `src/web/public/app.js`
3. Document in `README.md`

## Reporting Bugs

Use the GitHub issue tracker with the following information:

- **Title**: Clear, concise description
- **Environment**: Node.js version, OS, Antigravity version
- **Steps to reproduce**: Numbered steps
- **Expected behavior**: What should happen
- **Actual behavior**: What actually happens
- **Logs**: Include terminal output if relevant

## Suggesting Features

Open a GitHub issue with:

- **Problem**: What limitation are you hitting?
- **Proposed solution**: What would you like to see?
- **Alternatives**: Any other approaches you've considered?
- **Use case**: How would this help your workflow?

## 🎯 Areas Where Help Is Needed

| Area | Difficulty | Description |
|------|-----------|-------------|
| Extraction heuristics | Medium | Improve `src/extractor.ts` to capture more structured data |
| Project detection | Easy | Better regex for extracting project names from file paths |
| Test coverage | Medium | Add unit tests for extractor, database, and compressor |
| Web viewer polish | Easy | UI improvements, animations, accessibility |
| File watcher | Medium | Implement `chokidar`-based real-time scanning |
| FTS5 search | Hard | Upgrade search when sql.js adds FTS5 support |
| Multi-IDE support | Hard | Extend to support other AI coding assistants |

---

Thank you for making Antigravity Mem better! 🧠
