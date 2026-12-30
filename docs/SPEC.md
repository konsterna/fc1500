# FC-1500 specification

This document is the entry point for the specifications of the
FLAT FC-1500, the FOUNDATION language, the functional assembly and
the program file format.

Status: skeleton. The sections below are placeholders; each is
filled in by the milestone that owns it, before the implementation
that depends on it.

The founding decisions behind this specification are recorded as
ADRs: the product name and homage (ADR 0001), the SECD machine
(ADR 0002), the role of FOUNDATION and the file format (ADR 0003),
the rendering split (ADR 0004), and the independent versioning of
the implementation, this specification's language and assembly
parts, and the file format (ADR 0005).

## 1. The machine

The reduction machine is in the SECD lineage (ADR 0002): four
registers — a value stack S, a flat environment E, a control
list C of instructions, and a dump D of saved frames — advanced
by a pure step function. Evaluation is strict (call by value).
Two counters are part of the specified behaviour, not an
implementation detail: the reduction step counter, and the heap
cell counter below.

### 1.1 Values

A value is one of: an integer (unbounded in this specification),
a boolean, a text string, the empty list (nil), a pair, or a
closure. Pairs and closures are cells of the heap (1.2); a pair
value or closure value is a reference to such a cell, and two
references to one cell are the same value. A distinguished
dummy value appears only inside environments, as the
placeholder written by DUM and consumed by RAP (1.3); it is
never a program value.

The environment is a chain of heap cells, each holding one
value and the rest of the chain; the empty environment is the
end of the chain. LD n pushes the value at de Bruijn index n
(0 is the most recently bound value).

### 1.2 The cell budget

The real machine's 2.6 KB user area is expressed as a heap cell
budget: the heap holds at most that many cells. The heap's
cells are pair cells (CONS), closure cells (LDF) and
environment cells, one for each environment extension (DUM,
AP, RAP). Allocating beyond the budget is a machine fault,
never a silent stop — but allocation first triggers garbage
collection (1.5), so the fault fires only when the cells still
in use fill the heap. The default budget is 1300 cells.

### 1.3 Instructions (machine level)

The assembly text format for these instructions is section 2;
this section fixes their meaning.

- LDC v — push the literal v. v must be an integer, boolean,
  text or nil; a pair or closure constant is a fault.
- LD n — push the environment value at index n. An out-of-range
  index is a fault.
- LDF c — push a closure of code c over the current environment.
  Costs 1 cell.
- DUM — push the dummy placeholder onto the environment.
  Costs 1 cell.
- AP — the stack holds, from the top, a closure and below it the
  argument. Pop both; save (stack, environment, control) on the
  dump; continue with an empty stack, the closure's environment
  extended by the argument, and the closure's code. Costs 1
  cell. Applying a non-closure is a fault.
- RAP — like AP, except the closure's environment must begin
  with the dummy written by an earlier DUM, and the current
  environment must also begin with that dummy. The dummy in the
  closure's environment is replaced by the (recursive) closure
  itself, tying the recursive knot. Any other shape is a fault.
- RTN — pop a value; restore the top call frame from the dump
  and push the value onto its stack. With an empty dump, RTN
  halts the machine with the value.
- SEL t f — pop a boolean (any other value is a fault); save the
  rest of the control list as a control frame on the dump;
  continue with branch t or f.
- JOIN — pop a control frame and continue with its control list.
  Joining without one is a fault, as is running off the end of a
  branch without JOIN.
- ADD, SUB, MUL, DIV, REM — pop two integers (the deeper one is
  the left operand) and push the result. DIV and REM are floor
  division and its remainder; a zero divisor is a fault, as is a
  non-integer operand.
- EQ — pop two values and push their structural equality.
- LT, GT — pop two integers and push the comparison.
- CONS — pop the head (top of stack) and the tail below it and
  push the pair: a list is built tail first, head last. Costs 1
  cell.
- CAR, CDR — pop a pair and push its first or second component.
  A non-pair is a fault.
- ATOM — pop a value and push whether it is not a pair.
- STOP — halt with the value on top of the stack.

Running off the end of the control list restores the top call
frame like RTN; with an empty dump it halts with the value on
top of the stack. STOP and these halts are the only normal
exits.

### 1.4 Faults and budgets

Every failure is a named machine fault value (division by zero,
stack underflow, applying a non-closure, and so on); the machine
never fails with an unspecified error. Two budgets bound a run:
the cell budget (1.2) and an optional step budget. Exceeding
either is a fault. A run reports its outcome — the halted value
or the fault — together with the steps taken and the number of
heap cells in use when the machine halted.

### 1.5 Garbage collection

The heap is collected by a copying collector. Collection runs
only at an allocation point, when the heap is full: the cells
reachable from the machine's roots — the stack, the current
environment, and the stacks and environments saved on the
dump — are copied to a fresh heap, and the run continues in
the compacted heap. Code lists are not roots: an LDC constant
is a literal (1.3), so code never holds a heap reference.

Collection is specified by its effect, never by internal heap
layout (ADR 0002). Copying moves cells, so the address behind
a pair or closure value may change at any allocation point;
this is never observable as program semantics:

- A run's outcome — its halted value or fault, and its step
  count — is the same with collection as it would be with an
  unbounded heap, except that a run whose live cells fill the
  heap still faults with the cell budget fault (1.4).
- Structural equality (EQ) compares the graphs reachable from
  two values, not their addresses; two separately built lists
  with equal components are equal.
- The cell count a run reports is the number of cells in use
  when the machine halted, after any collections.

One write to the heap happens outside collection: RAP replaces
the dummy in the head environment cell of the closure it
applies (1.3), tying the recursive knot in place. No other
instruction mutates a cell.

## 2. The functional assembly

Placeholder. The instruction set, the assembly text format, and
the assembler/disassembler contract. Owner: milestone 0.2.0,
completed in 0.6.0.

## 3. The FOUNDATION language

Placeholder. Expressions, conditional expressions, recursive
definitions, list operations, numbers and strings, and the
standard prelude. A program is a set of definitions. Owner:
milestone 0.3.0, completed in 0.6.0.

## 4. The program file format

Placeholder. The file format is FOUNDATION source text itself,
imported and exported verbatim. Owner: milestone 0.5.0.

## 5. The device

Placeholder. The LCD (156 x 7 dots), the keyboard, the modes
(RUN, DEF, RESERVE), the plotter peripheral and the heap
expansion module. Owner: milestones 0.4.0 and 0.5.0.
