# ADR 0013: The inspector replays the program from its initial state

Status: accepted (2027-01-01)

## Context

The inspector of #23 (SPEC 5.7) steps an assembly program one instruction at a time and shows S, E, C, D, the heap occupancy and the step count at each point. The shell bridge of ADR 0012 is stateless: the web shell holds text (the entered definitions) and passes it with each call, and the Haskell side keeps nothing between calls. A stepping inspector seems to need the opposite - a live machine state held somewhere between Step presses - and the candidates are: hold the state on the Haskell side behind a handle, serialize the state (heap included) into the page and back, or recompute it.

## Decision

- The bridge stays stateless. Its one inspector operation, `inspect(source, steps)`, assembles the program text and steps the machine from its initial state by at most the given number of instructions, stopping early at a halt or a fault, and returns the snapshot as text. Step, Run and Pause in the panel are the shell asking for a larger step count; Reset asks for zero.
- The core side is `Fc1500.Inspect`: `inspectSteps` over the machine's own `step`, and `snapshotText` for the wire form - one fact per line (STATUS, STEPS, CELLS, VALUE or FAULT, then the register entries prefixed S, E, C, D), which the shell parses structurally, in keeping with the bridge's display-text discipline. The snapshot's registers are display text, rendered once in the core, so the panel composes nothing about the machine.
- Agreement with the conformance runner is not a hope but a test: the core suite steps every conformance vector's program to its end through this path and checks the halted value or fault, and the step and cell counts where the vector pins them, against the vector's expectation.

## Consequences

- Asking for step n costs n steps of recomputation. The programs the panel is for are teaching programs under the machine's budgets (1,300 cells; the factorial vector runs 77 steps), so the quadratic feel of repeated stepping stays far below anything a user can notice, and Run's pace is set by the shell's tick, not by the cost.
- No state can leak or go stale between the page and the core: the program text in the panel is the whole of the input, and editing it simply changes what the next call assembles.
- If a future inspector needs states too large for replay - long-running programs under raised budgets - the seam is this one operation: a stateful variant can replace it behind the same snapshot format without the panel changing.
