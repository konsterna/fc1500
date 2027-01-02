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

A program text is a sequence of characters; whitespace (spaces, tabs, carriage returns and line feeds) separates tokens and is otherwise without meaning, so a text whose lines end in a carriage return and a line feed reads exactly as the same text with line feeds alone. The word REM, appearing where a token could start, begins a comment that runs to the end of the line; comments are discarded before parsing. A definition is not a line: a definition ends where the next definition begins (with LET or DEF) or at the end of the text, and an expression may span lines.

Names and keywords are case-insensitive: `fact`, `Fact` and `FACT` are one name, and the canonical form of a name is its uppercase spelling. A name is an ASCII letter followed by ASCII letters and digits. The keywords LET, DEF, IF, THEN, ELSE, AND, OR, NOT, MOD and REM are reserved and cannot be used as names; neither can the literal words TRUE, FALSE and NIL, nor the built-in names CONS, HEAD, TAIL, BEEP, SHOW and TIME (3.6).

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
- BEEP(P, L) records a sound of pitch P and length L in the run's sound log (the machine's BEEP, 1.3), and evaluates to NIL. P is a frequency in hertz and L a duration in milliseconds. A pitch or length of zero or less is a rest: the event takes its length and sounds nothing (5.4). A non-integer argument is a machine fault, as for the arithmetic operations.
- SHOW(P) records the picture P as the run's shown picture (the machine's SHOW, 1.3), and evaluates to P itself, so a shown picture can take part in the rest of the expression. P must be a picture — a proper list of exactly seven integers (1.4); any other value is a machine fault. The prelude's DOT, OVER and LIT (3.8) build and read pictures.

CONS, HEAD, TAIL, BEEP and SHOW are always defined, and cannot be redefined (3.7).

TIME is a built-in name of a different kind: not a function but a value — the run's clock reading (1.4), the seconds since midnight when the evaluation began, as an integer. The reading is the same throughout one evaluation, however often TIME is named. TIME cannot be redefined, and applying it is an error (3.7), as applying any value is.

Evaluation is strict. To evaluate a call, the argument expressions are evaluated from left to right, and then the definition's body is evaluated with the parameters bound to those values - with the one exception of CONS, whose second argument is evaluated before its first, as its entry above states. An infix operation evaluates its left operand first and then its right. An IF evaluates its condition, which must be a boolean — any other value is a machine fault — and then evaluates exactly one of its branches. Every operator evaluates all of its operands. A name defined by LET stands for its expression: using the name evaluates the expression at that point, so a LET definition whose expression would fault does not fault until the name is used, and a LET definition that is never used is never evaluated.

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
DEF POW2(N) = IF N <= 0 THEN 1 ELSE 2 * POW2(N - 1)
DEF ROWS(X, Y, R) = IF R = 7 THEN NIL ELSE CONS(IF R = Y THEN POW2(X) ELSE 0, ROWS(X, Y, R + 1))
DEF DOT(X, Y) = IF (X < 0) OR (X > 155) OR (Y < 0) OR (Y > 6) THEN ROWS(0, 7, 0) ELSE ROWS(X, Y, 0)
DEF BITOR(A, B) = IF A = 0 THEN B ELSE IF B = 0 THEN A ELSE BITOR(A / 2, B / 2) * 2 + (A MOD 2) + (B MOD 2) - (A MOD 2) * (B MOD 2)
DEF OVER(P, Q) = IF P = NIL THEN Q ELSE CONS(BITOR(HEAD(P), HEAD(Q)), OVER(TAIL(P), TAIL(Q)))
DEF ROWAT(P, N) = IF N = 0 THEN HEAD(P) ELSE ROWAT(TAIL(P), N - 1)
DEF LIT(P, X, Y) = IF (X < 0) OR (X > 155) OR (Y < 0) OR (Y > 6) THEN FALSE ELSE (ROWAT(P, Y) / POW2(X)) MOD 2 = 1
LET BLANK = CONS(0, CONS(0, CONS(0, CONS(0, CONS(0, CONS(0, CONS(0, NIL)))))))
```

- LENGTH(XS) is the number of elements of the list XS.
- APPEND(XS, YS) is the list of XS's elements followed by YS's elements.
- REVERSE(XS) is the list of XS's elements in the opposite order. It is written for clarity, with APPEND doing the work once per element; a program that reverses long lists writes its own accumulating version.
- SUM(XS) is the sum of the list of integers XS.
- BLANK is the picture (1.4) with no dot lit.
- DOT(X, Y) is the picture with only the dot in column X and row Y lit; a column outside 0 to 155 or a row outside 0 to 6 gives BLANK. ROWS(X, Y, R) is its working: the row masks from row R on. POW2(N) is 2 to the power N, and 1 for a power of zero or less.
- OVER(P, Q) is the picture with a dot lit wherever P or Q lights it, row by row; BITOR(A, B) is its working, the bitwise or of two row masks.
- LIT(P, X, Y) is whether the picture P lights the dot in column X and row Y; a column or row outside the glass is FALSE. ROWAT(P, N) is its working: the mask of row N of P.

### 3.9 Worked examples

The language's sample programs: one program text, and the RUN expressions evaluated against it. The implementation's tests compile and run these programs verbatim, and the results below are part of this specification, as the assembly's worked examples are part of section 2 (2.7).

```text
DEF FACT(N) = IF N = 0 THEN 1 ELSE N * FACT(N - 1)
DEF GCD(A, B) = IF B = 0 THEN A ELSE GCD(B, A MOD B)
DEF FIB(N) = IF N < 2 THEN N ELSE FIB(N - 1) + FIB(N - 2)
DEF BALANCE(B, R, P, M) = IF M = 0 THEN B ELSE BALANCE(B + B * R / 100 - P, R, P, M - 1)
```

- FACT(5) evaluates to 120.
- OVER(DOT(0, 0), DOT(1, 1)) evaluates to (1 2 0 0 0 0 0), the picture with the first two diagonal dots lit, by the prelude's picture definitions (3.8).
- GCD(48, 36) evaluates to 12.
- FIB(10) evaluates to 55.
- BALANCE is a loan repaid in equal payments: B is the balance, R the interest charged per period in percent, P the payment per period, and M the number of periods remaining. Interest is integer arithmetic, so each period's interest is B * R / 100 with the division rounding down. BALANCE(10000, 1, 1000, 3) evaluates to 7272, through balances of 9100 and 8191; the last period's interest is 8191 * 1 / 100 = 81.
- SUM(CONS(1, CONS(2, CONS(3, NIL)))) evaluates to 6, by the prelude's SUM (3.8).
