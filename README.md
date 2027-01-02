# FLAT FC-1500

A functional pocket computer: an emulator of a fictional pocket computer built around a reduction machine in the SECD lineage, the FUNDAMENTAL programming language that runs on it, and the functional assembly the language compiles to. The name FUNDAMENTAL expands, in the manner of BASIC, to Functional Definition And Mathematical Expression Notation Teaching Aid Language.

The FC-1500 is an homage to the SHARP PC-1500 (1981): the form factor, the 26-character dot-matrix LCD, the keyboard layout and the mode keys are modelled on it. What is inside is different by design: there is no BASIC and no line-numbered procedure. A program is a set of definitions, and running a program is evaluating one expression.

New to the machine? The [getting-started tutorial](docs/tutorial.md) walks through a first session - expressions, definitions, lists, the function keys, program files and the errors - and the demo page carries the same first steps as a guide that performs them for you.

## Status

Pre-1.0. The machine (SPEC sections 1 and 2), the FUNDAMENTAL language (SPEC section 3), the program file format (SPEC section 4) and the device shell (SPEC section 5) - the device itself in the browser, with its RUN, DEF and RESERVE modes, its inspector console with application and value watches and rewind, its dockable workbench panes, its program files and library, its heap expansion module and its plotter - are implemented, with a published conformance suite and sample programs. Milestone 0.8.0 added the device clock (the built-in TIME), synthesized sound (BEEP, recorded by the machine and sounded by the device) and LCD dot graphics (pictures as values, shown with SHOW). As of 0.8.0 the six sections of the SPEC are complete and stand as the v1 candidates: the text the 1.0.0 freeze adopts is this text, amended only where a defect is found and recorded.

> **CAUTION:** Until 1.0.0, the FUNDAMENTAL language specification, the assembly specification and the program file format are unstable and carry no compatibility guarantee. The implementation, the language specification, the assembly specification and the file format are versioned independently under SemVer; 1.0.0 is the specification freeze.

## Repository layout

- `core/` — the Haskell core: the reduction machine, the assembler and disassembler, and the FUNDAMENTAL compiler. Pure logic, tested natively with cabal.
- `web/` — the TypeScript web shell: the device rendering (SVG body and keys, Canvas LCD) and the inspector. A fully static site, no backend.
- `docs/` — the specifications. [docs/SPEC.md](docs/SPEC.md) is the index; the sections live in [docs/spec/](docs/spec/), one file each. Decisions are recorded as ADRs in [docs/adr/](docs/adr/).
- `conformance/` — the conformance vector set of SPEC section 6, published for other implementations, with its own [README](conformance/README.md).

## Development

Haskell core (GHC and cabal via ghcup):

```sh
cd core
cabal build all --enable-tests
cabal test all
```

Web shell (Node and pnpm; pnpm only, never npm or yarn):

```sh
cd web
pnpm install --frozen-lockfile
pnpm verify
pnpm dev
```

The Haskell core also compiles to JavaScript with GHC's JavaScript backend. The toolchain spike in [spike/](spike/) proves that route end to end in a browser; see its README for the exact build and verification steps.

## License

MIT. See [LICENSE](LICENSE).
