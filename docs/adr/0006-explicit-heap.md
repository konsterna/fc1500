# ADR 0006: The machine has an explicit heap; pair and closure values are references

Status: accepted, 2026-12-30.

## Context

Issue #12 implemented the SECD core with values as immutable
trees and the cell budget as a bare counter: no heap existed,
so nothing could be collected, and an exhausted budget faulted
even when most counted cells were unreachable. Issue #13 (the
copying garbage collector) needs a heap whose reachability is
real. It also has to survive RAP: the recursive closure's
environment contains the closure itself, a cycle that a tree
representation can only express through laziness and that no
reachability count over trees can traverse.

## Decision

- The machine state carries an explicit heap: a finite map
  from addresses to cells. A cell is a pair cell (two values),
  a closure cell (code and an environment), or an environment
  cell (one value and the rest of the environment chain).
- A pair value and a closure value are addresses. The
  environment is a chain of environment cells, represented by
  an address or its absence.
- RAP writes through the heap: it replaces the dummy in the
  head environment cell of the applied closure, tying the
  recursive knot in place (SPEC 1.5). This is the machine's
  only cell mutation, and it is what lets a copying collector
  move the knot like any other cycle, through its forwarding
  table.
- EQ is structural equality of the graphs reachable from two
  values, decided coinductively so cyclic environment graphs
  terminate.
- A halted value is reported as the reference the machine
  halted with. A readback function renders a value against the
  final heap for display and for tests: pairs become trees,
  closures and the dummy are opaque.
- The reported cell count is the number of heap cells in use
  at the halt, and DUM now costs 1 cell: the dummy occupies an
  environment cell like any other binding. The costs of CONS,
  LDF, AP and RAP are unchanged from issue #12.

## Consequences

- The collector is a textbook copying collector over three
  cell kinds, with the registers S, E and D as its only roots;
  code is never a root because LDC constants are literals.
- Values no longer have a derived structural equality that
  means anything; code must use the heap-aware equality.
- FOUNDATION (milestone 0.3.0) and the shell (0.4.0) print
  values through the readback, never by inspecting references.
