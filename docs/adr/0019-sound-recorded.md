# ADR 0019: Sound is recorded, not performed

Status: accepted (2027-01-02)

## Context

The reference machine sounds a buzzer; the FC-1500 was silent. Milestone 0.8.0 (issue #122) closes that gap, under the owner's direction that the sound be synthesized. The difficulty is the same shape as the clock's (ADR 0018): the core is a pure step function, replayed exactly by the inspector and compared step by step by the conformance suite. A machine that performed sound as it stepped would carry an effect no replay could reproduce, and the shell — not the core — is where the visitor's computer can actually make a noise.

## Decision

The machine records sound; it does not perform it. A new instruction, BEEP, pops a pitch and a length and appends one event to the run's sound log (1.4). The log never affects any other instruction. A halted run's outcome reports the log in recording order, beside the value, the steps and the cells; a faulted run reports the fault alone, and its events are a property of a replay, like its counts.

In FUNDAMENTAL, BEEP(P, L) is a built-in that records the event and evaluates to NIL. The pitch is a frequency in hertz and the length a duration in milliseconds. A pitch or length of zero or less is a rest: the event takes its length and sounds nothing — no new fault was added for out-of-range values, so the fault set of 1.4 is unchanged.

The device sounds a halted evaluation's log as the evaluation completes, synthesized by the shell (5.4); a faulted evaluation sounds nothing. The inspector and its console do not sound (5.7): sounding is the device's alone. Across the bridge (ADR 0012), the events travel in the evaluate operation's success text, appended as a SOUNDS line of pitch:length pairs; the shell's bridge adapter splits the line off the display text and hands the events to its synthesizer, so the session state machine stays pure and the LCD text is exactly what it was.

The structure is the writer monad's, without the syntax. A run pairs its value with an accumulated output; the empty run's output is empty; sequencing two computations concatenates their outputs in order — the monoid facts a writer is built on, stated here as a transition system and an outcome record rather than as a monad, because FUNDAMENTAL has no types in which a monad could be declared, and because a log a replay must reproduce is better specified as data with an order than as an effect awaiting a handler. Inside the language the correspondence is invisible, which is the point: BEEP(P, L) denotes NIL in every context, and the log is observable only where an outcome is — on the device and in a conformance vector, never in a program.

## Alternatives considered

Performing the sound inside the step function was rejected: the core is pure, and there is nothing to perform with in a step — the effect would have to be faked by the very replay machinery whose exactness is the project's point. Returning the log as a value the program can read was rejected: a program that can read its own sound log can branch on it, and then the log is program data with an ordering the language would have to specify, for no use the reference machine suggests. Sounding a faulted run's events up to the fault was rejected: the outcome of a faulted run reports nothing but the fault (1.4), and the device follows the outcome. A dedicated fault for a negative pitch or length was rejected in favor of the rest rule: rests are ordinary in music, and the fault set stays as the conformance suite knows it.
