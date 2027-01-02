# ADR 0020: Pictures are values; showing is the run's display channel

Status: accepted (2027-01-02)

## Context

The reference machine draws on its LCD with a cursor and plotting commands (GCURSOR, POINT, LINE): a position held in the machine, mutated by statements. Milestone 0.8.0 (issue #123) closes the graphics gap under the owner's direction that the design be functional, Elm-style — a picture as a value a program computes, not a state the machine keeps. The questions were what a picture is, how programs build one, and how one reaches the glass.

## Decision

A picture is an ordinary value: a proper list of exactly seven integers, the masks of the display's rows, bit 2^c for column c (1.4). No new value kind was added, so pictures are built, passed, compared and read back with the machinery that already exists, and a picture in a conformance vector is seven integers.

Programs build pictures in the language. SHOW is the one new built-in and the one new instruction: it records the value on top of the stack as the run's shown picture — validated at that moment, so a value that is not a picture faults (NotAPicture) — and leaves the value in place, so SHOW(P) evaluates to P and composes inside an expression. The construction kit lives in the standard prelude (3.8), written in FUNDAMENTAL itself like the list operations: DOT(X, Y) is the one-dot picture (a coordinate outside the glass gives the blank picture), OVER(P, Q) overlays two pictures row by row, LIT(P, X, Y) reads a dot back, and BLANK is the empty picture.

The shown picture is part of the run's outcome, beside the value and the sound log (ADR 0019): a halted run reports the last picture it was shown, a faulted run reports the fault alone. The device draws a halted evaluation's picture on the glass in place of its value (5.4); the inspector and its console do not show pictures (5.7). Across the bridge (ADR 0012), the picture travels in the evaluate operation's success text as a PICTURE line of seven decimal integers, which the shell's adapter turns into row masks for its LCD renderer; the session state machine gains the picture as part of its display state, dismissed by a key press exactly as a message is (5.3).

## Alternatives considered

The reference machine's own model — a cursor position and drawing statements — was rejected on the owner's direction: it is procedural state of exactly the kind the machine elsewhere refuses, and a replay would have to reproduce a drawing history rather than a value. Rendering any result that happens to be picture-shaped was rejected: a list of seven integers is also data, and a device that draws it has made a computation's ordinary result unreadable. A dedicated picture value kind was rejected: it would ripple through the display forms, the heap read-back and the vector value notation for a distinction the list representation already carries, and it would take pictures out of the reach of the language's own list operations. Drawing primitives as further built-ins (a machine DOT, a machine OVER) were rejected in favor of the prelude: the kit is expressible in FUNDAMENTAL, the prelude is where such definitions already live, and keeping the machine to one new instruction keeps the assembly — and the conformance suite's account of it — small.
