## 1. The machine

The reduction machine is in the SECD lineage (ADR 0002): four registers — a value stack S, a flat environment E, a control list C of instructions, and a dump D of saved frames — advanced by a pure step function. Evaluation is strict (call by value). Two counters are part of the specified behavior, not an implementation detail: the reduction step counter, and the heap cell counter below.

### 1.1 Values

A value is one of: an integer (unbounded in this specification), a boolean, a text string, the empty list (nil), a pair, or a closure. Pairs and closures are cells of the heap (1.2); a pair value or closure value is a reference to such a cell, and two references to one cell are the same value. A distinguished dummy value appears only inside environments, as the placeholder written by DUM and consumed by RAP (1.3); it is never a program value. It can still reach the stack, by LD from an environment that holds it, and there it behaves as a value of no other kind: it is equal under EQ only to the dummy itself, ATOM of it is true, and the operations that require an integer, a boolean or a pair fault on it as on any value of the wrong kind. A run may halt with it on the stack; it reads back as `<dummy>` (6.2).

The environment is a chain of heap cells, each holding one value and the rest of the chain; the empty environment is the end of the chain. LD n pushes the value at de Bruijn index n (0 is the most recently bound value).

### 1.2 The cell budget

The real machine's 2.6 KB user area is expressed as a heap cell budget: the heap holds at most that many cells. The heap's cells are pair cells (CONS), closure cells (LDF) and environment cells, one for each environment extension (DUM, AP, RAP). Allocating beyond the budget is a machine fault, never a silent stop — but allocation first triggers garbage collection (1.5), so the fault fires only when the cells still in use fill the heap. The default budget is 1300 cells; a run configuration may set a different one - the conformance vectors do, to exercise collection and the budget fault in small runs (6.1) - and the heap expansion module of 5.8 is the device's way of setting a larger one.

### 1.3 Instructions (machine level)

The assembly text format for these instructions is section 2; this section fixes their meaning.

- LDC v — push the literal v. v must be an integer, boolean, text or nil; a pair or closure constant is a fault.
- LD n — push the environment value at index n. An out-of-range index is a fault.
- LDF c — push a closure of code c over the current environment. Costs 1 cell.
- DUM — push the dummy placeholder onto the environment. Costs 1 cell.
- AP — the stack holds, from the top, a closure and below it the argument. Pop both; save (stack, environment, control) on the dump; continue with an empty stack, the closure's environment extended by the argument, and the closure's code. Costs 1 cell. Applying a non-closure is a fault.
- RAP — like AP, except the closure's environment must begin with the dummy written by an earlier DUM, and the current environment must also begin with that dummy. The dummy in the closure's environment is replaced by the (recursive) closure itself, tying the recursive knot. Any other shape is a fault.
- RTN — pop a value; restore the top call frame from the dump and push the value onto its stack. With an empty dump, RTN halts the machine with the value.
- SEL t f — pop a boolean (any other value is a fault); save the rest of the control list as a control frame on the dump; continue with branch t or f.
- JOIN — pop a control frame and continue with its control list. Joining without one is a fault, as is running off the end of a branch without JOIN.
- ADD, SUB, MUL, DIV, REM — pop two integers (the deeper one is the left operand) and push the result. DIV and REM are floor division and its remainder; a zero divisor is a fault, as is a non-integer operand.
- EQ — pop two values and push their structural equality.
- LT, GT — pop two integers and push the comparison.
- CONS — pop the head (top of stack) and the tail below it and push the pair: a list is built tail first, head last. Costs 1 cell.
- CAR, CDR — pop a pair and push its first or second component. A non-pair is a fault.
- ATOM — pop a value and push whether it is not a pair.
- TIME — push the run's clock reading (1.4).
- BEEP — pop two integers, the length from the top and the pitch below it, and record a sound event of that pitch and length in the run's sound log (1.4). A non-integer operand is a fault. Costs no cells.
- SHOW — record the value on top of the stack, which stays there, as the run's shown picture (1.4), replacing any picture recorded earlier in the run. The value must be a picture; any other value is a fault. Costs no cells.
- STOP — halt with the value on top of the stack. With an empty stack it faults (HaltWithEmptyStack, 1.4).

Any instruction that needs more values than the stack holds faults with StackUnderflow (1.4), RTN included. Running off the end of the control list behaves exactly as RTN, its faults included - except that a control frame on top of the dump makes it the MissingJoin fault, as the JOIN entry above states. STOP and these halts are the only normal exits.

### 1.4 Faults and budgets

Every failure is a named machine fault; the machine never fails with an unspecified error. The faults are:

- StackUnderflow — an instruction needed more values than the stack held.
- AppliedNonClosure — AP or RAP found a value that is not a closure where the closure was required.
- CarOfNonPair, CdrOfNonPair — CAR or CDR found a value that is not a pair.
- NotAnInteger — an arithmetic or comparison instruction found a value that is not an integer.
- NotABoolean — SEL found a value that is not a boolean.
- NotAPicture — SHOW found a value that is not a picture (1.4).
- DivisionByZero — DIV or REM with a zero divisor.
- EnvironmentIndexOutOfRange — LD with an index outside the environment.
- NonLiteralConstant — LDC with a constant that is not a literal (1.3).
- RapWithoutDummy — RAP without the dummy at the head of both environments it joins (1.3).
- JoinWithoutControlFrame — JOIN with no control frame on the dump.
- ReturnInsideBranch — RTN whose top dump frame is a control frame.
- MissingJoin — control ran off the end of a branch without JOIN.
- HaltWithEmptyStack — a halt reached with an empty stack (1.3).
- CellBudgetExhausted — the cell budget (1.2) is exhausted: the cells still in use fill the heap.
- StepBudgetExhausted — the step budget below is exhausted.

Several faults carry the offending value, or the instruction and the value, as a payload. A payload is diagnostic only: the constructor is the fault's identity for every specification purpose, and it is the constructor that a conformance vector names (6.2) and that the device displays (5.4).

Two budgets bound a run: the cell budget (1.2) and an optional step budget. Exceeding either is a fault. Steps are counted one per executed instruction, STOP and an instruction that faults included; running off the end of a control list is not an instruction and counts no step. The step budget bounds executed instructions, so it does not apply to running off the end: a run that has spent its whole budget and then runs off the end of its control list halts or returns as 1.3 describes — and faults with MissingJoin inside a branch — rather than with the step budget fault. A halted run reports its outcome as the value it halted with, the steps taken, the number of heap cells in use when the machine halted, the sound events it recorded, and the picture it was shown, if any. The cells in use are the cells the heap holds at the halt: every cell allocated and not reclaimed by a collection (1.5), whether or not any value still reaches it — the count is of allocated cells, not of live ones. A faulted run reports the fault alone: it has no value, and its step and cell counts are properties of a replay (5.7), not of the outcome.

A run is also given a clock reading: an integer, the seconds since midnight (0 to 86399) that the machine's clock showed when the run began. The reading is an input, like the budgets, and it is fixed for the whole run: TIME pushes it whenever it executes, so the outcome of a run is a function of its program and its reading together, and a replay given the same reading is the same run. Where a reading comes from is the device's affair (5.4, 5.7); the machine only receives it.

A run accumulates a sound log as it goes: each BEEP appends one event, a pitch and a length, and the log never affects any other instruction. A halted run reports the log in the order the events were recorded; a faulted run reports the fault alone, and its events, like its step and cell counts, are a property of a replay (5.7), not of the outcome. The machine records sound; it does not perform it. Sounding the log is the device's affair (5.4).

A run may also be shown a picture. A picture is a value like any other: a proper list of exactly seven integers, the masks of the display's seven rows (5.1), the first integer for the top row. In a mask, the bit of weight 2^c, for c from 0, is the dot in column c, counting from the left, and the dot is lit when the bit is set. SHOW records the stack's top value as the run's shown picture, replacing any picture recorded earlier, so a run is shown at most one picture, the last one it was shown. A halted run reports its shown picture with its outcome, as it reports its sound log; a faulted run reports the fault alone. The machine records the picture; it does not draw it. Drawing it is the device's affair (5.4).

### 1.5 Garbage collection

The heap is collected by a copying collector. Collection runs only at an allocation point, when the heap is full: the cells reachable from the machine's roots — the stack, the current environment, and the stacks and environments saved on the dump — are copied to a fresh heap, and the run continues in the compacted heap. Code lists are not roots: an LDC constant is a literal (1.3), so code never holds a heap reference.

Collection is specified by its effect, never by internal heap layout (ADR 0002). Copying moves cells, so the address behind a pair or closure value may change at any allocation point; this is never observable as program semantics:

- A run's outcome — its halted value or fault, and its step count — is the same with collection as it would be with an unbounded heap, except that a run whose live cells fill the heap still faults with the cell budget fault (1.4).
- Structural equality (EQ) compares the graphs reachable from two values, not their addresses; two separately built lists with equal components are equal.
- The cell count a run reports is the number of cells in the heap when the machine halted, after any collections (1.4): cells a collection reclaimed are gone from it, and cells no collection reclaimed are counted whether or not a value still reaches them.

One write to the heap happens outside collection: RAP replaces the dummy in the head environment cell of the closure it applies (1.3), tying the recursive knot in place. No other instruction mutates a cell.
