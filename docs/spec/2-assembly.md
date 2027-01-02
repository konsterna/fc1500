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
             | "CONS" | "CAR" | "CDR" | "ATOM" | "BEEP" | "SHOW" | "TIME" | "STOP"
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
- `BEEP` — `( pitch length — )`. Record a sound event of the pitch below and the length on top, in the run's sound log (1.4).
- `SHOW` — `( picture — picture )`. Record the value on top of the stack, which stays there, as the run's shown picture (1.4).
- `TIME` — `( — integer )`. Push the run's clock reading (1.4).
- `STOP` — `( value — )`. Halt with the value on top of the stack.

### 2.5 The assembler and disassembler contract

The assembler reads a whole program text and yields either the program's instructions or one assembly error (2.6). It is a pure function of the text: no state, no environment, no partial result.

The disassembler prints a program in the canonical form:

- The main block comes first, one instruction per line, then each block in the order its label was first needed, preceded by a blank line and its header line; a block's instructions are indented by two spaces.
- Blocks are named `b1`, `b2`, ... in that order. A block used twice is printed once, under one name.
- Literals are printed in their shortest form: integers without leading zeros or a plus sign, text with only the escapes of 2.1, using `\uXXXX` exactly for the characters below U+0020 that have no named escape, and for U+007F; every other character is printed as itself.
- The text ends with a single line feed. The empty program, which has no lines, is the empty text.

The round-trip contract: for every program whose LDC constants are literals — every program the assembler can produce — assembling the disassembly yields the same program, instruction for instruction. Disassembling an arbitrary text and reassembling it yields the text's canonical form, so the disassembler also serves as the format's normalizer. A program whose LDC constant is not a literal has no text form; the disassembler rejects it with an error rather than inventing one.

### 2.6 Assembly errors

Assembly fails with exactly one error, the first the assembler meets in reading order, each carrying the line it was found on - except the cyclic chain, which is found only once the whole text has been read and names the label at fault instead of a line:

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
