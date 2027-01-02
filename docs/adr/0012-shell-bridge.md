# ADR 0012: The shell bridge is a separate Haskell program exposing three synchronous functions

Status: accepted (2027-01-01)

## Context

Milestone 0.4.0 wires the Haskell core into the web shell for real: DEF must enter definitions, RUN must evaluate, RESERVE must check names (SPEC section 5), and the answers are display lines the core alone can produce. The toolchain spike of #10 proved the core runs in a browser as a standalone program that writes one line into the page, but a working device needs the shell to call the core, synchronously, inside a key press, and render the returned line in the same frame. The questions are where that program lives and what its interface is. The spike directory declares itself a spike, not a product, so product code does not belong in it; and the core library itself is pure and platform-free, so JavaScript FFI does not belong in it either.

## Decision

- A new top-level program, `shell/` (package `fc1500-shell`), holds the bridge: the core library compiled with GHC's JavaScript backend, registering three synchronous callbacks on `globalThis.fc1500` - `evaluate(definitions, expression)`, `checkDefinition(definition)`, `checkName(definitions, name)` - each returning `{ ok, text }` with the display text of SPEC section 5. It also writes the core's health line, so the spike's browser check keeps passing against the program the page actually loads. `shell/build.sh` copies its output to `web/public/core/all.js`, as the spike's build did.
- The operations themselves live in the core library (`Fc1500.Session`, with `Fc1500.Display` fixing the display texts), over source text: the shell holds the entered definitions as source - the program file format of SPEC section 4 is the source itself - and passes them with each call. The bridge is therefore stateless, the operations are testable with the native compiler, and the web shell decides nothing about the language: it renders what the core returns.
- The web shell validates every bridge result structurally before use (`web/src/core.ts`): a malformed result becomes a core fault line and a missing bridge a not-loaded line, so the session state machine always has a core to call.
- The callbacks are created with `GHC.JS.Foreign.Callback`'s `syncCallback1'` and `syncCallback2'`. That module exports the `Callback` type without its constructor, so the bridge recovers the wrapped `JSVal` with a coercion - `Callback` is a newtype over `JSVal`, for which the coercion is the representation identity. The callbacks must stay synchronous: an asynchronous bridge would force the session logic to render before the answer exists.
- The spike in `spike/` is untouched and remains the toolchain's record; its build script is no longer the one that feeds the page.

## Consequences

- Building the page now requires building the bridge first (`shell/build.sh`, then `pnpm build` in `web/`); the generated `all.js` stays a gitignored build artifact.
- Extending the device (the inspector of #23, persistence in 0.5.0) means adding operations to `Fc1500.Session` and one callback each - the protocol and the statelessness do not change.
- The coercion is the one sharp edge: it is sound exactly as long as `Callback` remains a newtype over `JSVal`, which is its definition in the backend's base library. If a future GHC exports the constructor or an accessor, the coercion goes away.

## Amendment (2027-01-01): two operations added

The bridge as built for #22 carried three operations. #23 added a fourth, `inspect` (ADR 0013), and #25 adds a fifth, `checkProgram`: the file text of a program file (SPEC 4.3) in, the definition count or the error line out, so a load is validated by the core before the shell replaces the definitions it holds. Both extensions followed the seam this ADR's consequences already described - one operation in the core's session module, one callback each - and the protocol and the statelessness are unchanged.

## Amendment (2027-01-01): the plotter operations

The plotter of SPEC 5.9 added two more operations, on the same terms: `plotTree(expression)` and `plotTrace(definitions, expression, budget)`. Both are total - what cannot be printed as a tree or a trace is the error line itself, which is what the plotter prints in its place - so both answer with a success carrying the lines to print. plotTrace takes the budget argument of the expansion amendment, like evaluate and inspect. The core module behind them is Fc1500.Plot; the trace walks the inspector's own replay, so the states it prints are the states of SPEC 5.7.

## Amendment (2027-01-02): the value-tree operation

The inspector's expandable values (SPEC 5.7, #99) added an eighth operation, `inspectValue(source, query, budget)`: the value tree of one value in a stepped state, one level deep, from Fc1500.Inspect's valueTreeText. It is a replay like inspect itself (ADR 0013) - the query names the step count and the value's address, and the core replays to that state and renders the value it finds there. The callback interface is the one constraint that shaped its form: GHC.JS.Foreign.Callback exports synchronous callbacks of at most three arguments, and the operation needs four pieces - source, step count, address and budget - so the step count and the address travel together in one query text ("<steps> <address>"), split once, structurally, in the bridge. The alternative, a callback taking a JavaScript array, would have put an untyped boundary inside the one module whose whole job is that the boundary is text.

## Amendment (2027-01-02): the watch operation

The watches of #102 add a thirteenth operation, `runWatch(source, query, budget)`: a run under a watch (SPEC 5.7), answered with the snapshot where the watch stops it, in inspect's line form, or with the watch's refusal line. The query packs the step count and the watch text ("<steps> <watch>") for the same callback-arity reason as inspectValue's query, and is split once, in the core. What a watch names had one new requirement on the core: an application watch names a block by its source label, and assembly has always discarded labels on the way to code - so Fc1500.Asm gains assembleBlocks, which resolves the main block and every labeled block against the whole program and keeps them apart under their labels, and the core matches a closure's code against the named block's code structurally.

## Amendment (2027-01-02): the console operation

The console (#101) adds a twelfth operation, `consoleRun(definitions, expression, budget)`. It takes the same three arguments as `evaluate` and differs in its success answer: where `evaluate` answers with the result's display line alone, `consoleRun` answers with the run itself - the halted snapshot's text, a `PROGRAM` line, and the compiled program's canonical disassembly - so a result value can be expanded by replaying that program through the existing `inspectValue` operation, with the result at the head of the halted stack. The compiled program is the dictionary's and the expression's own code, so the replay is the very run that produced the value; its cell addresses sit past the dictionary's own cells, as they did in the run. A failure - a text, entry or dictionary error, or a fault - answers with the device's error line, exactly as `evaluate` does, and carries nothing expandable.

## Amendment (2027-01-02): the configuration text carries the clock

The clock of ADR 0018 adds one more input to every budgeted operation: the run's clock reading (SPEC 1.4). No operation changes its shape: the reading travels inside the existing budget argument, which becomes a configuration text — the budget, a space, and the reading in seconds since midnight — split once, structurally, in the bridge, as the packed queries of the earlier amendments are. A bare budget text remains valid and means the default reading, so the shell's older call sites keep their meaning; the shell composes the text from the budget its expansion state selects and the reading the run calls for (the live clock for an evaluation, a fixed reading for an inspector run).
