# FC-1500 specification

This document is the entry point for the specifications of the FLAT FC-1500, the FUNDAMENTAL language, the functional assembly and the program file format.

Versions of the four streams (ADR 0005): implementation 0.3.0; assembly specification 0.1.0 (sections 1 and 2); FUNDAMENTAL language specification 0.1.0 (section 3); file format not yet versioned (section 4 is a placeholder). Each section is filled in by the milestone that owns it, before the implementation that depends on it.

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

FUNDAMENTAL is the language the FC-1500's definitions are written in. Its surface follows the BASIC of the machines it replaces — keyword-led definitions, parenthesized calls, word operators — while its model is the functional one of sections 1 and 2: a program is a set of definitions, evaluation is the strict evaluation of expressions, and there is no assignment and no statement. This section specifies the language. The parser that reads it is specified by the grammar and the abstract syntax (3.3, 3.4); the compiler that lowers it to the functional assembly of section 2 must preserve the evaluation and scope rules (3.6) and the error rules (3.7).

### 3.1 Programs and definitions

A program is a set of definitions. A definition binds a name to an expression (LET) or to a function of named parameters (DEF):

```text
LET LIMIT = 100
DEF FACT(N) = IF N = 0 THEN 1 ELSE N * FACT(N - 1)
```

The definitions are held in the machine's dictionary. Entering a definition adds it to the dictionary; entering a definition whose name is already defined replaces the previous definition of that name, whatever its kind. The dictionary is what the PRO mode edits and what the RUN mode evaluates against: in RUN mode the user enters an expression, which is evaluated against the current dictionary, and the resulting value is the run's result. How a value is displayed is the device's affair (section 5).

There are no statements and no assignment: a LET name, once defined, always stands for the value of its expression, and nothing in the language changes a definition except entering a new one under the same name.

### 3.2 Lexical structure

A program text is a sequence of characters; whitespace (spaces, tabs and line feeds) separates tokens and is otherwise without meaning. The word REM, appearing where a token could start, begins a comment that runs to the end of the line; comments are discarded before parsing. A definition is not a line: a definition ends where the next definition begins (with LET or DEF) or at the end of the text, and an expression may span lines.

Names and keywords are case-insensitive: `fact`, `Fact` and `FACT` are one name, and the canonical form of a name is its uppercase spelling. A name is a letter followed by letters and digits. The keywords LET, DEF, IF, THEN, ELSE, AND, OR, NOT, MOD and REM are reserved and cannot be used as names; neither can the literal words TRUE, FALSE and NIL, nor the built-in names CONS, HEAD and TAIL (3.6).

The literals are:

- An integer literal is a sequence of digits. Integers are unbounded, as in 1.1. A negative number is the unary minus operator applied to a literal, not part of the literal.
- A text literal is written between double quotes, with the same escapes as the assembly's text literals (2.1). A text literal may not span lines.
- TRUE and FALSE are the boolean literals, and NIL is the empty list. There is no list literal: a list is written as CONS applications ending in NIL (3.6).

### 3.3 Grammar

```text
program     := definition*
definition  := "LET" name "=" expression
             | "DEF" name "(" params ")" "=" expression
params      := name ("," name)*
expression  := "IF" expression "THEN" expression "ELSE" expression
             | orexpr
orexpr      := andexpr ("OR" andexpr)*
andexpr     := notexpr ("AND" notexpr)*
notexpr     := "NOT" notexpr | comparison
comparison  := additive (compop additive)?
compop      := "=" | "<>" | "<" | ">" | "<=" | ">="
additive    := term (("+" | "-") term)*
term        := factor (("*" | "/" | "MOD") factor)*
factor      := "-" factor | application
application := name "(" args? ")" | atom
args        := expression ("," expression)*
atom        := integer | text | "TRUE" | "FALSE" | "NIL" | name | "(" expression ")"
```

The grammar's quoted words match in any letter case (3.2). A comparison carries at most one operator: comparisons do not chain, so `A = B = C` is not an expression. An application names its function: the thing applied is always a name, never a computed expression, because this version of the language has no way to write a function as a value (3.6). An IF expression used as the operand of an operator is written in parentheses; as a call argument or a branch it needs none, because those positions hold a whole expression.

### 3.4 The abstract syntax

Parsing a program produces definitions and expressions in this form; the compiler and every other tool that works on parsed programs work on this tree, not on the text.

- `ValueDef x e` — a LET definition of the name x as the expression e.
- `FunctionDef f x1 ... xk e` — a DEF definition of the function f with the parameters x1 to xk as the expression e. A DEF has at least one parameter: a definition without parameters is a LET.
- `Integer n` — an integer literal.
- `Text s` — a text literal.
- `Boolean b` — TRUE or FALSE.
- `Nil` — NIL, the empty list.
- `Name x` — a name that is not applied: a parameter, or a LET definition used as a value.
- `Call f e1 ... ek` — an application of the name f, a DEF definition or a built-in, to the arguments e1 to ek.
- `If c t e` — a conditional expression: the condition c, the branch t taken when it is true, and the branch e taken when it is false.
- `Binary op l r` — an infix operation, where op is one of Add, Subtract, Multiply, Divide, Modulo, Equal, NotEqual, Less, Greater, LessOrEqual, GreaterOrEqual, And and Or.
- `Negate e` — unary minus.
- `Not e` — logical negation.

### 3.5 Operators

From loosest to tightest binding, the operators are: OR; AND; NOT; the comparisons (`=`, `<>`, `<`, `>`, `<=`, `>=`); `+` and `-`; `*`, `/` and MOD; unary minus; and application. Operators at one level associate to the left. The grammar (3.3) is the authority for this order; this section is its reading, and fixes what each operator means.

- `+`, `-` and `*` are integer addition, subtraction and multiplication, and unary `-` is integer negation. An operand that is not an integer is a machine fault (1.4).
- `/` is integer division with the machine's floor semantics (1.3): 7 / 2 is 3, and -7 / 2 is -4. MOD is the matching remainder, A MOD B = A - (A / B) * B, so -7 MOD 2 is 1. A zero divisor is a machine fault for both.
- `=` is the structural equality of any two values (1.5), and `<>` is its negation. Neither faults on any pair of values.
- `<` and `>` are the machine's integer comparisons. `<=` and `>=` are their combinations with equality: A <= B is (A < B) OR (A = B), and A >= B is (A > B) OR (A = B). An operand of an ordering comparison that is not an integer is a machine fault.
- AND and OR are the boolean operations, and NOT is boolean negation; an operand that is not a boolean is a machine fault. AND and OR evaluate both of their operands, as every operator in the language does: the IF expression is the only form that chooses what to evaluate (3.6).

### 3.6 Evaluation and scope

The language's values are the machine's values (1.1): integers, booleans, texts, nil, pairs and closures. A list is nil, or a pair whose second component is a list. The list operations are built into the language, and are the machine's list instructions under language names:

- CONS(X, XS) is the pair of X and XS (the machine's CONS, 1.3): the machine's CONS pairs the value on top of the stack with the value below it, so the XS expression is evaluated before the X expression. A list is built by CONS onto NIL: CONS(1, CONS(2, NIL)) is the list whose elements are 1 and 2.
- HEAD(XS) is the first component of the pair XS (the machine's CAR). HEAD of nil, or of any value that is not a pair, is a machine fault.
- TAIL(XS) is the second component of the pair XS (the machine's CDR), with the same fault rule.

CONS, HEAD and TAIL are always defined, and cannot be redefined (3.7).

Evaluation is strict. To evaluate a call, the argument expressions are evaluated from left to right, and then the definition's body is evaluated with the parameters bound to those values. An IF evaluates its condition, which must be a boolean — any other value is a machine fault — and then evaluates exactly one of its branches. Every operator evaluates all of its operands. A name defined by LET stands for its expression: using the name evaluates the expression at that point, so a LET definition whose expression would fault does not fault until the name is used, and a LET definition that is never used is never evaluated.

A definition's expression is written against the whole dictionary. A DEF body may name the definition it belongs to (recursion) and any other definition, earlier or later, so two definitions may be mutually recursive. A LET body may name any definition except its own name, and LET definitions may not form a cycle: LET A = B together with LET B = A is an error (3.7), because a LET stands for a value, and a cycle of values has no first value to stand for. A parameter shadows any dictionary name of the same spelling within its definition's body.

In this version of the language, functions are not values: a DEF name must always be applied, a LET name must never be applied, and no expression forms a function. The machine has closures (1.1); the language does not expose them.

### 3.7 Errors

Three classes of error are distinguished, by when they are found.

- Text errors are found by reading the text: a character that begins no token, a text literal that does not end on its line, a token out of place, a missing THEN or ELSE, and the rest of what the grammar (3.3) excludes. A text error is reported with its position, as a line and a column, and the first text error ends the reading: a program text with a text error defines nothing.
- Entry errors are found when a definition is entered: a definition under a reserved word or a built-in name (3.2, 3.6), and a DEF with a repeated parameter. An entry error rejects the definition and leaves the dictionary unchanged. Every other check on a definition is deferred, because a body is written against the whole dictionary (3.6) and the dictionary changes as definitions are entered: a definition may call a name that does not exist yet, provided the name exists when the definition is compiled for evaluation.
- Dictionary errors are found when an expression is compiled for evaluation — for a RUN expression, and for the definitions it reaches: a name that is not defined; a call with the wrong number of arguments; a DEF name used without being applied; a LET name applied as a function; a cycle among LET definitions. A dictionary error is reported before any part of the expression is evaluated.

Run-time failures are not language errors but the machine's faults (1.4), reached through the compiled assembly: division by zero, HEAD or TAIL of a value that is not a pair, arithmetic or an ordering comparison on a value of the wrong kind, an IF condition that is not a boolean, and the exhaustion of the step budget or the cell budget.

### 3.8 The standard prelude

The dictionary starts with the standard prelude: definitions written in FUNDAMENTAL itself, present before any user definition is entered. The prelude is ordinary definitions in every respect — a user definition of the same name replaces the prelude's (3.1) — except that it is always there first.

```text
DEF LENGTH(XS) = IF XS = NIL THEN 0 ELSE 1 + LENGTH(TAIL(XS))
DEF APPEND(XS, YS) = IF XS = NIL THEN YS ELSE CONS(HEAD(XS), APPEND(TAIL(XS), YS))
DEF REVERSE(XS) = IF XS = NIL THEN NIL ELSE APPEND(REVERSE(TAIL(XS)), CONS(HEAD(XS), NIL))
DEF SUM(XS) = IF XS = NIL THEN 0 ELSE HEAD(XS) + SUM(TAIL(XS))
```

- LENGTH(XS) is the number of elements of the list XS.
- APPEND(XS, YS) is the list of XS's elements followed by YS's elements.
- REVERSE(XS) is the list of XS's elements in the opposite order. It is written for clarity, with APPEND doing the work once per element; a program that reverses long lists writes its own accumulating version.
- SUM(XS) is the sum of the list of integers XS.

### 3.9 Worked examples

The language's sample programs: one program text, and the RUN expressions evaluated against it. The implementation's tests compile and run these programs verbatim, and the results below are part of this specification, as the assembly's worked examples are part of section 2 (2.7).

```text
DEF FACT(N) = IF N = 0 THEN 1 ELSE N * FACT(N - 1)
DEF GCD(A, B) = IF B = 0 THEN A ELSE GCD(B, A MOD B)
DEF FIB(N) = IF N < 2 THEN N ELSE FIB(N - 1) + FIB(N - 2)
DEF BALANCE(B, R, P, M) = IF M = 0 THEN B ELSE BALANCE(B + B * R / 100 - P, R, P, M - 1)
```

- FACT(5) evaluates to 120.
- GCD(48, 36) evaluates to 12.
- FIB(10) evaluates to 55.
- BALANCE is a loan repaid in equal payments: B is the balance, R the interest charged per period in percent, P the payment per period, and M the number of periods remaining. Interest is integer arithmetic, so each period's interest is B * R / 100 with the division rounding down. BALANCE(10000, 1, 1000, 3) evaluates to 7272, through balances of 9100 and 8191; the last period's interest is 8191 * 1 / 100 = 81.
- SUM(CONS(1, CONS(2, CONS(3, NIL)))) evaluates to 6, by the prelude's SUM (3.8).

## 4. The program file format

Placeholder. The file format is FUNDAMENTAL source text itself, imported and exported verbatim. Owner: milestone 0.5.0.

## 5. The device

The device is the shell around the machine of section 1: the LCD (156 x 7 dots), the keyboard of ADR 0010, the modes (RUN, DEF, RESERVE) and the power keys. The plotter peripheral and the heap expansion module are milestone 0.5.0 and are not specified here yet.

### 5.1 The display

The LCD shows one line of 26 characters in the font of ADR 0011. What the line shows is one of: the mode's readiness text (5.3) when the input line is empty, the input line being edited, or a message - a result or an error - after ENTER. A line longer than 26 characters is windowed: an input line is shown so the cursor stays visible, a message from its first character.

The dot line sits in the lower part of the glass, with margins on every side. Along the top of the glass, above the dot line, runs a strip of fixed annunciator segments: BUSY, SHIFT, RUN, DEF, RESERVE - only what this machine has (there are no angle units, because FUNDAMENTAL has no trigonometry, and no lowercase mark, because its source is uppercase-only). While the power is on, exactly one of RUN, DEF, RESERVE is lit, naming the mode; SHIFT is lit while the shift latch holds (5.3); BUSY is lit while the machine evaluates, and during the power-on self test (5.2). While the power is off the whole glass is dark, the segments showing only as the faint ghosts printed in the glass.

A value is displayed in the notation of 6.2, with the boolean and nil literals in the display's uppercase canonical form: an integer in decimal, `TRUE`, `FALSE`, `NIL`, a text value as a quoted literal with the escapes of 2.1, `(v1 v2 ... vn)` for a list, `(v1 . v2)` for a pair that is not a list, and `<CLOSURE>` for a closure.

### 5.2 Power

The device starts off: the display is dark and no key acts except ON. ON lights every dot briefly (the power-on self test) and puts the device in RUN mode with an empty input line. OFF clears the display, the input line and the mode (the next power-on starts in RUN); definitions entered in DEF and assignments made in RESERVE are retained across power-off, as the panel's HEAP SAFE GUARD print promises. Retention is for the session: reloading the page starts with the standard prelude only.

### 5.3 Modes and editing

MODE cycles the modes in the order RUN, DEF, RESERVE. The DEF key selects DEF mode directly. The readiness text of an empty input line names the mode: `RUN READY`, `DEF READY`, or, in RESERVE before a function key is chosen, `RESERVE: SELECT KEY`.

The input line is edited with the keyboard. A character key inserts its character at the cursor; SHIFT latches for the next key and gives the shifted character printed above the key on the panel - `<` and `>` on the parentheses, `,` on the minus key, and the rest as ADR 0010 transcribes them. The left and right keys move the cursor; SHIFT with the left key deletes the character before the cursor, SHIFT with the right key inserts a space at the cursor (the panel's DEL and INS). CL clears the input line. An evaluation result or error stays on the display until a key is pressed; a character key then starts a fresh line, while ENTER and CL return to the line that produced the message.

### 5.4 RUN mode

ENTER evaluates the input line as a FUNDAMENTAL expression (3.1) against the dictionary of the standard prelude and the definitions entered in DEF, under the default budgets (1.2, 1.4). The display shows the value (5.1), or the error: a text error as `TEXT ERROR <line>:<column> <message>`, a dictionary or entry error (3.7) as `ERROR: ` followed by the error's own words (for example `ERROR: UNDEFINED NAME FOO`, `ERROR: FACT TAKES 1, GOT 2`), and a machine fault as `ERROR: ` followed by the fault's display name (for example `ERROR: DIVISION BY ZERO`, `ERROR: HEAP FULL` for the cell budget of 1.2). The exact display texts are fixed by the core's display module and its tests.

### 5.5 DEF mode

ENTER enters the input line as one definition (3.1). A line that is not exactly one definition, a text error, or an entry error (3.7) is displayed as the error and nothing is entered. On success the display shows `<NAME> DEFINED` and the definition is in the dictionary from then on; redefining a name replaces it wholesale (3.6), the standard prelude included (3.8).

### 5.6 RESERVE mode

In RESERVE mode, pressing one of F1 to F6 selects that function key, and the display prompts `F<n>=` for a name. ENTER assigns the name to the key when the name is defined in the current dictionary, and shows `F<n> = <NAME>`; an undefined name is displayed as the error and changes nothing, and an empty name clears the assignment. In RUN mode, pressing an assigned function key types its name into the input line, so a definition is called by key and completed by hand. The function keys show their assignments on their tops in place of F1 to F6 - the shell's counterpart of the reference machine's slide-in template.

### 5.7 The inspector

Beside the device, the shell carries an inspector panel for assembly programs (section 2). The panel holds a program text, which the user may edit; loading it assembles the text, and an assembly error is shown in place of a state. For an assembled program the panel shows the machine's four registers S, E, C and D, the number of heap cells in use, and the step count, all in the display forms of this section: stack and environment values in the notation of 6.2, the control list as instruction lines with nested code in parentheses, and each dump frame as one line naming its kind, its saved stack and environment, and the head of its control list.

The controls are Step, Run, Pause and Reset. Step advances the machine by one instruction; Run advances it at a fixed pace until Pause, a halt or a fault; Reset returns to the initial state. The states shown are the machine's own, produced by the step function of section 1 - the same function the conformance runner of section 6 is built on - so stepping a program in the inspector passes through exactly the states the runner passes through. On a fault the panel shows the state before the faulting instruction, with the step count including that instruction, since an executed instruction counts even when it faults (1.4). The panel is a teaching instrument, not part of the machine: it has no effect on the device session of 5.2 to 5.6, and the machine has no knowledge of it.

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
