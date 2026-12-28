# AGENTS.md - canonical rules for fc1500

The single source of truth for how to work here, kept short on
purpose. If documents disagree, this file wins for how to work and
[docs/SPEC.md](docs/SPEC.md) wins for what the FC-1500 is; the
disagreement is a bug to fix in the same change.

## Iron rules

- **English only, everywhere in the repository:** code, comments,
  documentation, issues, pull requests, commit messages. American
  English spelling.
- **Strictest rules for both languages.** TypeScript: the strictest
  tsconfig in `web/tsconfig.json`, zero lint warnings, no `any`, no
  type assertions (`as`), no `@ts-ignore` / `@ts-expect-error`, no
  `enum`, no barrel files; domain states are discriminated unions,
  errors are Result values. Haskell: build with `-Wall -Werror`,
  exhaustive pattern matching, no partial functions, expected
  failures are `Either` values, domain states are ADTs, never
  boolean flags.
- **Strict TDD with a verified RED.** Write the test first, run it,
  and confirm it fails for the expected reason before writing the
  implementation. Never change a test to make broken code pass
  unless the specification explicitly changed, said in the change.
- **Files over 1,000 lines trigger a split review.** Split by
  responsibility (for example separate modules for error types and
  data types). 1,000 lines is a review trigger, not a hard ban; if
  a file stays unsplit, record the reason in the change.
- **Regular expressions are a last resort:** ready-made functions
  first, then structural decomposition; a pattern only when it is
  genuinely regular, bounded, and clearer than the alternatives.
- **Supply chain.** JavaScript dependencies are managed with pnpm
  only, through the Flatt Takumi Guard registry (`.npmrc` holds
  only the registry line), with a three-day quarantine
  (`minimumReleaseAge: 4320` and the peer/exact settings in
  `web/pnpm-workspace.yaml`), exact pinned versions, and a
  committed `pnpm-lock.yaml`. Verify settings by reading them back
  with `pnpm config get`, never by trusting the files. A security
  patch younger than three days bypasses the quarantine only
  through an explicit, documented exclusion. Haskell dependencies
  are pinned by the committed `core/cabal.project.freeze`. GitHub
  Actions are pinned to full commit SHAs, never tags.
- **Specs first, decisions as ADRs.** A behaviour change starts in
  [docs/SPEC.md](docs/SPEC.md); a hard-to-reverse or surprising
  decision gets an ADR in [docs/adr/](docs/adr/) in the same
  change.
- **Versioning.** The implementation, the FOUNDATION language
  specification, the assembly specification and the file format
  are versioned independently under SemVer. Until 1.0.0 (the
  specification freeze) none of them carries a compatibility
  guarantee.
- Never claim a check, a build, or a browser run that was not
  actually done; partial verification is reported as partial.

## Workflow

- One pull request per sub-issue by default, and the PR closes the
  issue. At most 2-3 closely related sub-issues may be bundled
  into one PR (one `Closes` line per issue); keeping the PR small
  outranks bundling. If a PR grows large, split it: close what is
  done and move the remainder to a new issue.
- `cabal build all` warning-free and `cabal test` fully passing is
  the completion bar for core changes; `pnpm verify` is the bar
  for web changes. State the actual test counts when reporting.
