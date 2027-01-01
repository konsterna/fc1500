# ADR 0015: The demo is deployed from GitHub Actions, with the toolchain installed the recorded way

Status: accepted (2027-01-02)

## Context

The demo site is a static build whose Haskell half (the bridge, web/public/core/all.js) is compiled with GHC's JavaScript cross compiler. Cloudflare Pages' own build image does not carry that compiler, so the site cannot be built by Pages' Git integration; something else has to build it and hand Pages the finished files.

The first version of the deploy workflow (PR #95) installed the toolchain by calling the runner image's preinstalled GHCup directly, and its first run failed at that step: GHCup-00010, "Unable to find a download for Tool ghc version 'javascript-unknown-ghcjs-9.12.2' on detected platform x86_64-linux-ubuntu-24.04". The cross compiler is not in GHCup's main release channel at all - it is published in the separate cross channel, keyed by an unknown-Linux platform rather than by distribution - and its bindist expects Emscripten 3.1.74, with the install run under emconfigure. The development machine's toolchain was installed exactly that way; the workflow had recorded none of it. The Stroke repository's deploy workflow, a sibling project deploying the same way, carries the working sequence and is the reference this decision follows.

## Decision

- GitHub Actions builds the site and uploads web/dist to a direct-upload Pages project with Wrangler; Pages' Git integration is not used.
- Wrangler runs from an exact-pinned npm package via `pnpm dlx`, not as a workspace dependency and not through the wrangler action, so the tool that deploys the site is installed under this repository's own pnpm configuration (the Flatt registry and the three-day quarantine of AGENTS.md).
- The toolchain is installed the recorded way: Emscripten 3.1.74 from a clone of the emsdk repository at that release tag; GHCup, GHC 9.12.2 and cabal 3.16.1.0 placed into $HOME/.ghcup by haskell-actions/setup; then the cross release channel is added and the cross compiler is installed under emconfigure, with the native compiler restored as the default afterwards.
- The Emscripten SDK and the whole GHCup tree are cached under exact keys naming every version their content is a function of, with no restore-keys, and each cache is saved immediately after the install that produces it - so a version bump is a cold rebuild rather than a stale restore, and a later step's failure cannot orphan a save.
- The job runs only while the DEMO_DEPLOY repository variable is set, so the workflow is inert until the owner's one-time account setup exists. The setup itself is the owner's and is deliberately not recorded in this repository.

## Consequences

- A cold run pays the full toolchain install (the Emscripten SDK and both compilers); warm runs restore both caches and skip every install step.
- The workflow is longer than the naive version, and every pin in it - action SHAs, the Emscripten tag, the compiler and cabal versions, the Wrangler version - is a reviewed dependency change when it moves.
- The first run after this change is the verification: the toolchain steps going green, and then the deployment itself, are what the failed run of 2027-01-02 could not reach.
