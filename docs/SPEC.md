# FC-1500 specification

This document is the entry point for the specifications of the FLAT FC-1500, the FUNDAMENTAL language, the functional assembly and the program file format.

Versions of the four streams (ADR 0005): implementation 0.2.0; assembly specification 0.1.0 (sections 1 and 2); FUNDAMENTAL language specification not yet versioned (section 3 is a placeholder); file format not yet versioned (section 4 is a placeholder). Each section is filled in by the milestone that owns it, before the implementation that depends on it.

The founding decisions behind this specification are recorded as ADRs: the product name and homage (ADR 0001), the SECD machine (ADR 0002), the role of FUNDAMENTAL and the file format (ADR 0003), the rendering split (ADR 0004), and the independent versioning of the implementation, this specification's language and assembly parts, and the file format (ADR 0005).

## 1. The machine

The reduction machine is in the SECD lineage (ADR 0002): four registers — a value stack S, a flat environment E, a control list C of instructions, and a dump D of saved frames — advanced by a pure step function. Evaluation is strict (call by value). Two counters are part of the specified behavior, not an implementation detail: the reduction step counter, and the heap cell counter below.

### 1.1 Values

A value is one of: an integer (unbounded in this specification), a boolean, a text string, the empty list (nil), a pair, or a closure. Pairs and closures are cells of the heap (1.2); a pair value or closure value is a reference to such a cell, and two references to one cell are the same value. A distinguished dummy value appears only inside environments, as the placeholder written by DUM and consumed by RAP (1.3); it is never a program value.

The environment is a chain of heap cells, each holding one value and the rest of the chain; the empty environment is the end of the chain. LD n pushes the value at de Bruijn index n (0 is the most recently bound value).

### 1.2 The cell budget

The real machine's 2.6 KB user area is expressed as a heap cell budget: the heap holds at most that many cells. The heap's cells are pair cells (CONS), closure cells (LDF) and environment cells, one for each environment extension (DUM, AP, RAP). Allocating beyond the budget is a machine fault, never a silent stop — but allocation first triggers garbage collection (1.5), so the fault fires only when the cells still in use fill the heap. The default budget is 1300 cells.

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
- STOP — halt with the value on top of the stack.

Running off the end of the control list restores the top call frame like RTN; with an empty dump it halts with the value on top of the stack. STOP and these halts are the only normal exits.

### 1.4 Faults and budgets

Every failure is a named machine fault value (division by zero, stack underflow, applying a non-closure, and so on); the machine never fails with an unspecified error. Two budgets bound a run: the cell budget (1.2) and an optional step budget. Exceeding either is a fault. A run reports its outcome — the halted value or the fault — together with the steps taken and the number of heap cells in use when the machine halted.

### 1.5 Garbage collection

The heap is collected by a copying collector. Collection runs only at an allocation point, when the heap is full: the cells reachable from the machine's roots — the stack, the current environment, and the stacks and environments saved on the dump — are copied to a fresh heap, and the run continues in the compacted heap. Code lists are not roots: an LDC constant is a literal (1.3), so code never holds a heap reference.

Collection is specified by its effect, never by internal heap layout (ADR 0002). Copying moves cells, so the address behind a pair or closure value may change at any allocation point; this is never observable as program semantics:

- A run's outcome — its halted value or fault, and its step count — is the same with collection as it would be with an unbounded heap, except that a run whose live cells fill the heap still faults with the cell budget fault (1.4).
- Structural equality (EQ) compares the graphs reachable from two values, not their addresses; two separately built lists with equal components are equal.
- The cell count a run reports is the number of cells in use when the machine halted, after any collections.

One write to the heap happens outside collection: RAP replaces the dummy in the head environment cell of the closure it applies (1.3), tying the recursive knot in place. No other instruction mutates a cell.

## 2. The functional assembly

The functional assembly is the machine's text form. It is what a programmer reads in a listing, what the conformance vectors are written in, and what FUNDAMENTAL (section 3) compiles to. The machine of section 1 works on instruction data; this section fixes how that data is written and read as text, and the contract between the assembler, which parses text into instructions, and the disassembler, which prints instructions as text.

The format is line-oriented — one instruction per line — in keeping with the machine it belongs to: a listing must survive a 26-character display and a printer listing, and a program is entered and edited line by line. Nested code (closure bodies and SEL branches) is not written inline in parentheses; it is written as labeled blocks elsewhere in the text and referred to by name (2.3). The price is a symbol table; the gain is that no line needs to nest, and a block used twice is written once.

### 2.1 Lexical structure

A program text is a sequence of lines, separated by line feeds; a trailing carriage return on a line is ignored. Whitespace within a line is spaces and tabs. A semicolon outside a text literal starts a comment, which runs to the end of the line. Blank lines and comment-only lines carry no meaning and may appear anywhere.

A line is one of:

- a block header: a label followed by a colon, alone on the line (2.3);
- an instruction: a mnemonic followed by its operands, separated by whitespace;
- nothing at all.

A label is a lowercase letter followed by lowercase letters, digits and hyphens: `fact`, `loop-1`, `then-2`. Mnemonics are the uppercase names of 2.5. The two namespaces never collide in practice, because a label appears only at the start of a line and is followed by a colon.

The operands are integers, literals and labels:

- An integer is an optional minus sign followed by digits. Integers are unbounded, as in 1.1. Leading zeros are accepted; the canonical form (2.5) never prints them.
- A literal, the operand of LDC, is an integer, the word `true`, the word `false`, the word `nil`, or a text literal. A text literal is written between double quotes and may use the escapes `\"` (a quote), `\\` (a backslash), `\n` (a line feed), `\t` (a tab) and `\uXXXX` (the character with the given four-digit hexadecimal code point). Any other escape is an error. A text literal may not span lines.
- A label operand names a block (2.3).

### 2.2 Grammar

```text
program     := block*
block       := header? instruction*
header      := label ":"
instruction := "LDC" literal
             | "LD" index
             | "LDF" label
             | "SEL" label label
             | nullary
index       := digit+                      (no sign)
literal     := integer | "true" | "false" | "nil" | text
nullary     := "DUM" | "AP" | "RAP" | "RTN" | "JOIN"
             | "ADD" | "SUB" | "MUL" | "DIV" | "REM"
             | "EQ" | "LT" | "GT"
             | "CONS" | "CAR" | "CDR" | "ATOM" | "STOP"
```

The first block has no header and is the program's main block; every later block begins with a header.

### 2.3 Blocks and labels

A block is a maximal run of instructions under one header (or, for the main block, before the first header). LDF takes one label operand, naming the block that becomes the closure body; SEL takes two, naming the blocks taken when the popped boolean is true and when it is false. A block may be named by any number of instructions, and the instructions share the one block: a body used by two LDF instructions is written once.

Blocks are not procedures and a label is not a jump target: control never falls through from one block into the next. A block is entered only as a closure body or as a branch, and left only as section 1 prescribes (a body ends with RTN, a branch with JOIN). The assembler checks names, not shapes: whether a body really ends with RTN is the program's affair, exactly as section 1 defines what the machine does when it does not.

One restriction keeps blocks finite as data: a block may not refer to itself, directly or through other blocks. The assembler rejects a cyclic chain of references. Recursion is not lost — it is expressed inside a block with DUM and RAP (2.7), never by a block naming itself.

Names must be defined exactly once. A header that repeats a label, and an instruction that names a label no header defines, are assembly errors (2.6).

### 2.4 Instruction reference

The semantics of every instruction are fixed in 1.3; this reference fixes the text form. The stack effect is written `( before — after )`, with the top of the stack at the right. Costs are as in 1.2 and 1.3.

- `LDC v` — `( — v )`. Push the literal v. v is an integer, `true`, `false`, `nil` or a text literal; nothing else may be written, so every LDC the assembler accepts is a literal the machine accepts.
- `LD n` — `( — v )`. Push the environment value at de Bruijn index n. The index is written without a sign.
- `LDF b` — `( — closure )`. Push a closure of block b over the current environment. Costs 1 cell.
- `DUM` — `( — )`. Push the dummy placeholder onto the environment. Costs 1 cell.
- `AP` — `( argument closure — value )`. Apply the closure to the argument. Costs 1 cell.
- `RAP` — `( argument closure — value )`. Like AP, tying the recursive knot through the dummy written by an earlier DUM. Costs 1 cell.
- `RTN` — `( value — )`. Return the value to the top call frame, or halt with it if there is none.
- `SEL t f` — `( boolean — )`. Continue with block t if the boolean is true, with block f if it is false.
- `JOIN` — `( — )`. Resume the control list saved by SEL.
- `ADD`, `SUB`, `MUL`, `DIV`, `REM` — `( a b — a op b )` over integers; the deeper value is the left operand. DIV and REM are floor division and its remainder.
- `EQ` — `( a b — boolean )`. Push the structural equality of the two values (1.5).
- `LT`, `GT` — `( a b — boolean )`. Compare two integers; the deeper value is the left operand.
- `CONS` — `( tail head — pair )`. Push the pair of the two values; a list is built tail first, head last. Costs 1 cell.
- `CAR` — `( pair — head )`. `CDR` — `( pair — tail )`.
- `ATOM` — `( v — boolean )`. Push whether v is not a pair.
- `STOP` — `( value — )`. Halt with the value on top of the stack.

### 2.5 The assembler and disassembler contract

The assembler reads a whole program text and yields either the program's instructions or one assembly error (2.6). It is a pure function of the text: no state, no environment, no partial result.

The disassembler prints a program in the canonical form:

- The main block comes first, one instruction per line, then each block in the order its label was first needed, preceded by a blank line and its header line; a block's instructions are indented by two spaces.
- Blocks are named `b1`, `b2`, ... in that order. A block used twice is printed once, under one name.
- Literals are printed in their shortest form: integers without leading zeros or a plus sign, text with only the escapes of 2.1, using `\uXXXX` exactly for the characters below U+0020 that have no named escape, and for U+007F.
- The text ends with a single line feed.

The round-trip contract: for every program whose LDC constants are literals — every program the assembler can produce — assembling the disassembly yields the same program, instruction for instruction. Disassembling an arbitrary text and reassembling it yields the text's canonical form, so the disassembler also serves as the format's normalizer. A program whose LDC constant is not a literal has no text form; the disassembler rejects it with an error rather than inventing one.

### 2.6 Assembly errors

Assembly fails with exactly one error, the first the assembler meets in reading order, each carrying the line it was found on:

- an unknown mnemonic;
- the wrong number of operands for a mnemonic;
- a malformed integer, or a negative LD index;
- an unterminated text literal, an unknown escape, or a malformed `\u` escape;
- a malformed literal (a bare word that is not `true`, `false` or `nil`, where LDC expects a literal);
- a malformed label where a block name is expected;
- a label defined twice;
- a label named but never defined;
- a cyclic chain of block references (2.3).

### 2.7 Worked examples

Arithmetic needs no blocks. This program halts with 42:

```text
LDC 40
LDC 2
ADD
STOP
```

Factorial shows the recursive pattern of the machine: DUM writes the dummy, RAP consumes it and ties the knot, and the body refers to the recursive closure at index 1 — not to its own block, which 2.3 forbids. The program halts with 120.

```text
DUM
LDC 5
LDF fact
RAP
STOP

fact:
  LD 0
  LDC 0
  EQ
  SEL done recurse
  RTN

done:
  LDC 1
  JOIN

recurse:
  LD 0
  LD 0
  LDC 1
  SUB
  LD 1
  AP
  MUL
  JOIN
```

Read the body top to bottom: if the argument is 0, the `done` branch pushes 1; otherwise the `recurse` branch computes `n - 1`, applies the closure at index 1 — the function itself, placed there by RAP — and multiplies. Each branch ends with JOIN, which returns control to the RTN after the SEL.

A list is built tail first, because CONS takes its head from the top of the stack. This program builds the list (1 2 3) and sums it with a recursive function, halting with 6:

```text
DUM
LDC nil
LDC 3
CONS
LDC 2
CONS
LDC 1
CONS
LDF sum
RAP
STOP

sum:
  LD 0
  ATOM
  SEL empty rest
  RTN

empty:
  LDC 0
  JOIN

rest:
  LD 0
  CDR
  LD 1
  AP
  LD 0
  CAR
  ADD
  JOIN
```

Note that the DUM comes before the list is built: RAP applies the closure on top of the stack to the argument below it, so the argument — here the list — must be pushed after the DUM and before the LDF, and the environment the closure captures at the LDF already holds the dummy.

## 3. The FUNDAMENTAL language

FUNDAMENTAL: Functional Definition And Mathematical Expression Notation Teaching Aid Language.

Placeholder. Expressions, conditional expressions, recursive definitions, list operations, numbers and strings, and the standard prelude. A program is a set of definitions. Owner: milestone 0.3.0, completed in 0.6.0.

## 4. The program file format

Placeholder. The file format is FUNDAMENTAL source text itself, imported and exported verbatim. Owner: milestone 0.5.0.

## 5. The device

Placeholder. The LCD (156 x 7 dots), the keyboard, the modes (RUN, DEF, RESERVE), the plotter peripheral and the heap expansion module. Owner: milestones 0.4.0 and 0.5.0.

## 6. Conformance vectors

Sections 1 and 2 fix the machine and its text form in prose. The conformance vectors pin them down in executable form: a set of small programs, each with the outcome the specification requires of it. An implementation conforms where it agrees with the vectors; where a vector and the prose disagree, one of them is wrong and the disagreement is a defect to be resolved, never silently tolerated. The vectors live in `core/conformance/` and are run by the `fc1500-vectors` runner; this section fixes their format.

### 6.1 The vector file

A vector is one UTF-8 text file, named with the extension `.vector`. It has two parts: a header of field lines, then a blank line, then the program text, verbatim, to the end of the file. The program is written in the functional assembly of section 2 and may itself contain blank lines and comments.

A field line is a key, a colon, and a value. Lines beginning with a semicolon are comments and may appear anywhere in the header. The fields are:

- `name` (required): the vector's name, unique within the set. A single line of plain text.
- `expect` (required): the required outcome, in one of the two forms of 6.2.
- `steps` (a non-negative integer): the exact number of reduction steps the run must take. Required when the expectation is a halt, and not permitted otherwise: a faulted run reports no step count (1.4), so there would be nothing to compare.
- `cells` (a non-negative integer): the exact number of heap cells in use when the machine halts. Optional; when present, it is compared exactly.
- `step-budget` (a positive integer): the run's step budget (1.4), overriding the runner's default of no step budget.
- `cell-budget` (a positive integer): the run's cell budget (1.2), overriding the default budget of 1300 cells.

An unknown key, a key given twice, a missing required field, a malformed value, or a header with no program after it makes the file not a vector at all: the runner reports it as an error, not as a failed vector.

### 6.2 Expectations

A halt expectation is the word `halt` followed by a value in the notation below. A fault expectation is the word `fault` followed by the name of a fault constructor of 1.4.

The value notation writes the value the machine halts with, as it is read back from the heap (1.5):

- an integer, `true`, `false` or `nil`, as in the assembly;
- a text literal, with the escapes of 2.1;
- `<closure>` for a closure, which is opaque: the notation says that the value is a closure and nothing more;
- `<dummy>` for the dummy value;
- `(v1 v2 ... vn)` for the list of the values v1 to vn: the pairs (v1 . (v2 . (... . nil))); `()` is nil;
- `(v1 . v2)` for a pair whose components are not a list.

A fault expectation names the constructor only, never the fault's payload. Payloads may carry heap references, whose addresses collection is free to change (1.5); the constructor is the part of a fault that is stable specification. A run that faults with a different constructor, or that halts when a fault was expected (or the reverse), fails the vector, as does a halted value that differs from the notation's value, a step count that differs from `steps`, or a cell count that differs from `cells`.

### 6.3 The runner

The runner takes vector files and directories on its command line; a directory contributes every `.vector` file in it, in name order. It assembles and runs each vector's program under the vector's budgets, compares the outcome as 6.2 prescribes, and prints one line per vector — its name, and whether it passed or how it failed — followed by a summary. Its exit status is zero when every vector passes and non-zero otherwise, so the suite can gate a build. Running the whole set is part of this project's continuous integration.

The initial set covers arithmetic (including the floor semantics of DIV and REM and the operand order of SUB), the literal forms, pairs and lists, structural equality, conditionals, closures as values, higher-order application, recursion, tail-recursive loops, garbage collection under a small cell budget, and the principal faults: division by zero, CAR of a non-pair, applying a non-closure, and the two budget faults.
