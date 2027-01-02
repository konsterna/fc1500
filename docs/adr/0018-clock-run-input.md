# ADR 0018: The clock is a run input

Status: accepted (2027-01-02)

## Context

The reference machine has a built-in clock that its language reads, and the FC-1500 had none. Milestone 0.8.0 (issue #121) closes that gap before the specification freezes. A clock is an awkward fit for this machine: the step function is pure, the inspector replays a run exactly (5.7), and the conformance suite compares runs step by step (section 6). A reading taken from a live clock during a run would make the same program a different run at every replay, and a run's outcome would depend on when its instructions happened to execute.

## Decision

A run is given a clock reading with its configuration, alongside the budgets of 1.4: an integer, the seconds since midnight the machine's clock showed when the run began. The reading is fixed for the whole run. A new instruction, TIME, pushes it; in FUNDAMENTAL, TIME is a built-in name for that value — not a function, and not redefinable.

The device takes the reading from its clock when an evaluation begins (5.4). The inspector fixes one reading when a program is loaded and again at Reset, and replays under it (5.7); a console entry keeps the reading it was evaluated under, so its expansion replays the same run. A conformance vector may state its reading in the `clock` field (6.1); the default is 0.

Across the bridge (ADR 0012), the reading travels in the configuration text the shell already passes with each call: the cell budget, a space, and the reading. A bare budget text remains valid and means the default reading, so the packing is an extension of the existing argument, not a new one.

## Alternatives considered

A clock the instruction reads live was rejected: replay — the inspector's whole method — would diverge from the forward run, and two conformance runs of one vector could disagree. Holding the reading in the dictionary, or in an environment slot, was rejected: the dictionary convention (ADR 0009) gives entries places that depend on the compilation context, an assembly program has no dictionary at all, and the reading is an input of the machine, not data of any program. Giving the reading as text, in the reference machine's style, was rejected: the language's arithmetic is integer-only, and a text reading invites parsing the language does not otherwise need; a program that wants the hour divides by 3600.
