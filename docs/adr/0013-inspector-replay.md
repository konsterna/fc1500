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

## Amendment (2027-01-02): the call-wise steps and the listing mark are computed in the core

The console parts of #74 grew the operation set along the same seam. The value tree (#99) replays like inspect and renders one value from the state it stops at. Step over and Step out (#100) are computed in the core as well: stepOverSource and stepOutSource replay to the panel's step count and then keep stepping the machine's own step function until the call-frame condition of SPEC 5.7 holds, answering with the snapshot there. The alternative - the shell probing with repeated inspect calls, one per instruction - would pay a full replay per probe step and re-derive the dump's frame structure from display text; the core steps directly and counts the dump's call frames where they are values, not lines. The listing's current-instruction mark is likewise computed in the core, structurally: the snapshot carries the block name and offset (the AT line) found by matching the control list against the program's blocks as the disassembler names them, because the shell comparing rendered instruction texts would be comparing two different renderings (the snapshot's parenthesized form against the listing's label form) and calling it identity.
