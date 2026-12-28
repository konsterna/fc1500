# ADR 0002: The reduction machine is in the SECD lineage

Status: accepted, 2026-12-29.

## Context

The FC-1500 needs one reduction machine that serves three
audiences at once: the assembly programmer, who reads machine
state while debugging; the specification, which must define
execution exactly enough for independent implementations to
agree; and the conformance suite, which compares machines step
by step. The machine also has to fit the pocket-computer fiction:
a small, strict machine with a bounded heap, where running out of
cells is a normal, reportable event.

The candidates were the SECD machine (Landin), the CEK machine
and the STG machine (the abstract machine behind compiled lazy
languages).

## Decision

- The machine is an **SECD machine**: a value stack (S), an
  environment (E), a control list (C) and a dump (D) holding
  saved (S, E, C) triples for calls. Evaluation is strict
  (call by value).
- Every transition counts as one **step**, and the machine
  carries a step counter. Step counts are part of the specified
  behaviour: the conformance vectors pin them, and the device
  displays them.
- Memory is accounted in **heap cells**. Allocation consumes
  cells from a fixed budget (the reference device's user area,
  expandable by the heap expansion module); exhaustion is a
  defined machine error, not a host failure. A copying garbage
  collector reclaims cells; collection is specified by its
  observable effect (execution continues with the same values),
  not by its timing.

## Rejected

- The STG machine. It is the right machine for compiled lazy
  code, but its machinery (spineless tagless graph updates,
  update frames, enter/return conventions) exists to make lazy
  compilation fast, not to be read. On a pocket computer it
  would be unexplained weight, and its laziness conflicts with
  the strict, step-counted behaviour the device promises.
- The CEK machine. A continuation environment instead of a dump
  is a small difference, but the dump is the more legible of the
  two for an inspector panel, and SECD is the historically
  documented machine for this device's era. Where the two
  differ, legibility wins.
- A register machine or a von Neumann core with a functional
  runtime on top. That inverts the fiction and the point of the
  project: here the functional machine is the hardware, and
  anything procedural would be the emulation layer.
