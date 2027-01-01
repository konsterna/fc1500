# Spike: the Haskell core in a browser

This directory is a toolchain spike, not a product. It proves the one route the FC-1500 shell depends on: the real `fc1500-core` library, compiled with **GHC's built-in JavaScript backend** (no standalone GHCJS, no other legacy route), executing in a real browser.

The spike program (`app/Main.hs`) takes the machine name from `fc1500-core`, computes 10! = 3628800 in Haskell, and writes "FLAT FC-1500 core online: 10! = 3628800" into the page's `#core-status` element through the JavaScript FFI. If that text appears in the browser, the whole chain works.

Since milestone 0.4.0 the page loads the shell bridge in `../shell` instead of this spike; the bridge keeps the same health line, so the verification below still passes against it. This spike remains the toolchain's record. Running this build overwrites `web/public/core/all.js` with the spike program - rebuild `../shell` afterwards to restore the working device.

## Prerequisites

- ghcup with the cross compiler installed: `ghcup install ghc --set javascript-unknown-ghcjs-9.12.2` (provides `javascript-unknown-ghcjs-ghc` and `javascript-unknown-ghcjs-ghc-pkg` on PATH). The native compiler is GHC 9.12.2 as well; the freeze files pin `base` 4.21 for both.
- Node and pnpm, for the web shell in `../web`.

## Build and verify

```sh
# 1. Compile the spike and copy the output to web/public/core/
./build.sh

# 2. Build the web shell (web/public is copied into dist verbatim)
cd ../web
pnpm install
pnpm build

# 3. One-time: install the headless Chromium used by the check
pnpm exec playwright install chromium

# 4. Serve dist and assert the Haskell result in a real browser
#    (from the repository root)
web/node_modules/.bin/tsc -p spike/tsconfig.json
node spike/verify-spike.mts
```

Expected output of the last step:

```text
core-status: FLAT FC-1500 core online: 10! = 3628800
spike verification: PASS
```

Opening `web/dist/index.html` through any static server shows the same line under the heading.

## Notes and gotchas

- `build.sh` passes `--with-hc-pkg` explicitly, resolved from the ghcup shim to the real binary. cabal does not derive the cross compiler's ghc-pkg from the compiler name here: it searches the compiler's directory for `ghc-pkg` names the ghcup cross install does not use, then falls back to the native ghc-pkg on PATH and refuses the version mismatch (or, with a same-version native compiler, silently interrogates the wrong package database).
- `build.sh` removes `dist-newstyle` first: a cache written by an interrogation against the wrong package database otherwise survives and keeps failing. The spike is small, so a clean build is cheap.
- The JavaScript FFI convention is GHC's, not the old GHCJS one: the import string is an expression denoting a function, which the generated code applies to the arguments verbatim - so an arrow function must be parenthesized (`"((x) => { ... })"`), and `$1`-style placeholders are not substituted.
- The generated `web/public/core/all.js` (about 1.8 MB) is a build artifact and is gitignored, never committed.
- Dependency versions for the JavaScript build are pinned by this directory's `cabal.project.freeze`, generated with the cross compiler. The native build in `../core` has its own freeze; both pin the same versions because both compilers are GHC 9.12.2.
- The executable is marked not buildable off the JavaScript architecture, so a native `cabal build` in this directory skips it instead of failing on the JavaScript FFI.
