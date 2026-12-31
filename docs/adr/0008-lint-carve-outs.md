# ADR 0008: Lint rule carve-outs live in the configuration, with their rationale

Status: accepted, 2026-12-31.

## Context

The TypeScript conventions ban `eslint-disable` comments outright, and this repository's AGENTS.md claims the strictest rule set with zero lint warnings. The ESLint configuration nevertheless carried two carve-outs — functional rules switched off for test files, and `functional/immutable-data` switched off for src/main.ts — one of them with no rationale recorded anywhere. An audit against konsterna/muse-dev-rules (issue #51) asked for a recorded decision: are configuration-level carve-outs permitted here, and under what conditions?

## Decision

- Configuration-level carve-outs are permitted, under four conditions: the carve-out lives in web/eslint.config.mjs itself, never as an inline `eslint-disable` comment in a source file; each carve-out block carries a comment stating its rationale; the scope is the narrowest that works (named files or file patterns, named rules); and every other rule continues to apply to the excepted files.
- The two existing carve-outs are ratified under those conditions. Test files (`**/*.test.ts`, `**/*.spec.ts`) are excepted from `functional/no-throw-statements` and `functional/immutable-data`: assertions fail by throwing, and fixtures are built by incremental mutation before the pure subject under test is invoked; the full type-checked rule set still applies to them. src/main.ts, the imperative shell, is excepted from `functional/immutable-data` only: the Canvas 2D context is stateful by specification (fillStyle and globalAlpha are properties, not methods), so the rule cannot apply to the shell it exists to bound; all logic lives in the pure modules the rule does cover.
- A new carve-out is a decision of the same weight as this one: it is added to the configuration with its rationale in the same change, and the change says why the rule cannot hold for that scope.

## Rejected

- Removing the carve-outs. The main.ts exception is forced by the Canvas API's design, and forcing test code through the same two rules would contort fixtures without protecting any production behavior.
- Inline `eslint-disable` comments as the mechanism. They scatter the exceptions across the sources, where no single review can see them all; the configuration is the one place a reader can audit every exception at once.
