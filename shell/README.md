# Shell bridge: the Haskell core in the browser

This directory is the device shell's Haskell half: the real `fc1500-core` library, compiled with **GHC's built-in JavaScript backend** (no standalone GHCJS, no other legacy route), exposed to the web shell in `../web` as five synchronous functions on `globalThis.fc1500`:

- `evaluate(definitions, expression, budget)` - RUN mode (SPEC 5.4); the budget is the cell budget the expansion module selects (SPEC 5.8)
- `checkDefinition(definition)` - DEF mode (SPEC 5.5)
- `checkName(definitions, name)` - RESERVE mode (SPEC 5.6)
- `inspect(source, steps, budget)` - the inspector (SPEC 5.7, ADR 0013): assemble the program and replay it from its initial state by at most the given number of steps, under the budget's configuration; the text of a success is the snapshot in its line form
- `checkProgram(source)` - a program file load (SPEC 4.3): the text of a success is the count of definitions the file holds
- `plotTree(expression)` - the plotter's tree print (SPEC 5.9): the tree's lines, or the error line; always a success
- `plotTrace(definitions, expression, budget)` - the plotter's trace print (SPEC 5.9): the trace's lines, or the error line; always a success

Each returns `{ ok: true, text }` with the display text of the result, or `{ ok: false, text }` with the display text of the error - the exact lines of SPEC section 5, produced by `Fc1500.Session`, `Fc1500.Inspect` and `Fc1500.Display` in the core, so the web shell renders them and decides nothing. The program also writes the core's health line into the page's `#core-status` element ("FLAT FC-1500 core online: 10! = 3628800"), the proof the toolchain spike in `../spike` established; that spike remains the toolchain's record, and this program is what the page actually loads.

## Prerequisites

- ghcup with the cross compiler installed: `ghcup install ghc --set javascript-unknown-ghcjs-9.12.2` (provides `javascript-unknown-ghcjs-ghc` and `javascript-unknown-ghcjs-ghc-pkg` on PATH). The native compiler is GHC 9.12.2 as well; the freeze files pin `base` 4.21 for both.
- Node and pnpm, for the web shell in `../web`.

## Build and verify

```sh
# 1. Compile the bridge and copy the output to web/public/core/
./build.sh

# 2. Build the web shell (web/public is copied into dist verbatim)
cd ../web
pnpm install
pnpm build

# 3. Serve dist and run the device verification, whose scenario
#    drives the whole chain - DEF, RUN, RESERVE - in a real
#    browser (from the repository root)
web/node_modules/.bin/tsc -p spike/tsconfig.json
node spike/verify-device.mts
```

## Notes and gotchas

- `build.sh` passes `--with-hc-pkg` explicitly, resolved from the ghcup shim to the real binary, for the same reason as the spike's build: cabal does not derive the cross compiler's ghc-pkg from the compiler name in this setup.
- `build.sh` removes `dist-newstyle` first: a cache written by an interrogation against the wrong package database otherwise survives and keeps failing. The program is small, so a clean build is cheap.
- The JavaScript FFI convention is GHC's, not the old GHCJS one: the import string is an expression denoting a function, which the generated code applies to the arguments verbatim - so an arrow function must be parenthesized (`"((x) => { ... })"`), and `$1`-style placeholders are not substituted.
- The generated `web/public/core/all.js` (about 1.8 MB) is a build artifact and is gitignored, never committed.
- Dependency versions for the JavaScript build are pinned by this directory's `cabal.project.freeze`, generated with the cross compiler. The native build in `../core` has its own freeze; both pin the same versions because both compilers are GHC 9.12.2.
- The executable is marked not buildable off the JavaScript architecture, so a native `cabal build` in this directory skips it instead of failing on the JavaScript FFI.
- The bridge functions are synchronous callbacks registered with `GHC.JS.Foreign.Callback`. They must stay synchronous: the web shell's session logic calls them inside a key press and renders the returned line in the same frame.
