# Getting started with FUNDAMENTAL

A first session with the FLAT FC-1500 and its language, FUNDAMENTAL. Everything in this tutorial can be typed on the machine in the browser, and every result printed here is the result the machine gives - the implementation's test suite runs each worked example, so this document cannot drift from the machine. The **Getting started** panel on the demo page performs the first six steps for you, one button per step; this tutorial is the same session, explained, and then taken further.

The machine this page describes is specified in the SPEC ([SPEC.md](SPEC.md)); this tutorial teaches by example and the SPEC decides where the two could be read differently.

## 1. Turning on, and the RUN mode

Press ON. The display lights every dot for a moment - the power-on self test - and settles on `RUN READY`. The machine is in RUN mode: the mode in which a line you type is an expression, and ENTER evaluates it.

Type `2 + 3 * 4` and press ENTER. The display answers:

```text
14
```

Multiplication binds tighter than addition, so this is 2 + 12. A comparison answers with a boolean: `3 < 4` gives `TRUE`. A text value answers as itself, in quotes: `"SUM"` gives `"SUM"` - shown on the glass in capitals, because the display's font has no lowercase forms.

OFF turns the machine off. Definitions you have entered are kept across it - the panel's HEAP SAFE GUARD print is the promise - but reloading the page starts again from the standard prelude alone (section 4 below).

## 2. Definitions: the DEF mode

Press the DEF key. The display reads `DEF READY`. In DEF mode a line enters one definition. Type:

```text
DEF DOUBLE(X) = X + X
```

and press ENTER. The display answers `DOUBLE DEFINED`. A definition gives a name to a function of named parameters: DOUBLE takes one argument, X, and its body is the expression after the equals sign. Nothing has been computed yet - a definition is entered, not run.

Press MODE twice - the modes cycle RUN, DEF, RESERVE, RUN - and back in RUN type `DOUBLE(21)`:

```text
42
```

The factorial shows the shape of the language. Enter, in DEF:

```text
DEF FACT(N) = IF N = 0 THEN 1 ELSE N * FACT(N - 1)
```

`FACT DEFINED`. An IF expression chooses exactly one of its branches: if N is 0 the answer is 1, and otherwise N times the factorial of N - 1 - FACT naming itself, which is recursion, the ordinary way of repeating a computation in this language. In RUN, `FACT(5)` gives `120`.

A name can also be given to a value. In DEF, `LET LIMIT = 100` enters LIMIT as 100, and in RUN, `LIMIT + 1` gives `101`. A LET name always stands for its expression's value; there is no assignment and nothing changes it except entering a new definition under the same name - entering a definition whose name is already defined replaces the old one, of either kind.

## 3. Lists

The language's values are integers, booleans, texts, and lists. A list is built with CONS, which pairs a head element with the rest of the list, and ends with NIL, the empty list. In RUN:

```text
CONS(1, CONS(2, CONS(3, NIL)))
```

answers `(1 2 3)` - the display's way of writing the list whose elements are 1, 2 and 3. HEAD takes the first element and TAIL the rest: `HEAD(CONS(1, CONS(2, CONS(3, NIL))))` gives `1`, and TAIL of the same list gives `(2 3)`.

Four definitions are present before you enter anything - the standard prelude, written in FUNDAMENTAL itself. LENGTH counts a list's elements, SUM adds them, APPEND joins two lists and REVERSE turns one around:

```text
LENGTH(CONS(1, CONS(2, CONS(3, NIL))))     gives 3
SUM(CONS(1, CONS(2, CONS(3, NIL))))        gives 6
APPEND(CONS(1, NIL), CONS(2, NIL))         gives (1 2)
REVERSE(CONS(1, CONS(2, CONS(3, NIL))))    gives (3 2 1)
```

The prelude is ordinary definitions in every respect: a definition of your own under the name LENGTH replaces the prelude's.

## 4. The function keys: RESERVE

A definition you call often can be put on a function key. Press MODE until the display reads `RESERVE: SELECT KEY`, press F1 - the display prompts `F1=` - type `FACT` and press ENTER: `F1 = FACT`, and the F1 key top now shows FACT in place of F1, the shell's counterpart of the reference machine's slide-in template. Back in RUN, pressing F1 types `FACT` into the line; complete the call by hand - `(5)` and ENTER - and the answer is `120` again. Entering an empty name at the prompt clears an assignment.

## 5. Programs: files, the library, and the plotter

Definitions live in the machine until the page is reloaded; to keep them, the **Program file** panel saves them. A program file is FUNDAMENTAL text itself - the definitions in entry order, one per line, nothing else - and loading a file replaces the entered definitions wholesale, after the whole file has been checked. The round trip is exact: a program saved, loaded back and run again evaluates exactly as it did, and a second save is the same text as the first.

The **Program library** panel holds five preset programs as magazine listings - factorial, greatest common divisor, Fibonacci numbers, a loan balance, and the average of a list - each with an expression to try. Loading one is the same load as a file's, through the same check.

The **Plotter** panel prints on paper. Print tree draws an expression's reading as indented lines - the tree of `1 + 2 * 3` shows the `+` above its operands, with the `*` nested under it - and Print trace prints a run step by step: the step count, the instruction at the head of the control list, and the top of the stack, ending with the run's HALT line or its fault.

## 6. Reading the errors

Three kinds of error can meet you, and the display tells them apart.

A machine fault is a run that cannot continue: `1 / 0` answers `ERROR: DIVISION BY ZERO`, and `HEAD(NIL)` answers `ERROR: HEAD OF A NON-PAIR`. The fault is named, always - the machine never fails with an unspecified error.

A dictionary error is found before anything is evaluated, when an expression is compiled against the definitions it reaches: `NOSUCH(1)` answers `ERROR: UNDEFINED NAME NOSUCH`, and, with FACT defined, `FACT(1, 2)` answers `ERROR: FACT TAKES 1, GOT 2`. A definition may call a name that does not exist yet; the error comes only when an evaluation reaches it and the name is still missing.

A text error is a line that does not read: it is reported with its position, as `TEXT ERROR 1:9 ...`, and the first one ends the reading. An entry error - a definition under a reserved word or a built-in name such as CONS, or a DEF with a repeated parameter - rejects the definition and leaves the dictionary unchanged.

## 7. Under the cover: assembly and the inspector

FUNDAMENTAL compiles to the machine's functional assembly, and the **Inspector** panel steps assembly programs through the machine itself - the registers S, E, C and D, the cells in use and the step count at each point. The panel starts with the factorial in assembly:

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

DUM writes a placeholder into the environment, LDF pushes the closure of the block named `fact`, and RAP ties the recursive knot through the placeholder, so the body can reach its own closure - at environment index 1 - without the block naming itself, which the assembly forbids. Step through it: 77 steps, 8 cells, and a halt with 120 on the stack. The assembly is section 2 of the SPEC, with the worked examples of 2.7; the conformance vectors in the repository's `conformance/` directory pin the machine's behavior in executable form, for this implementation and any other.

## 8. Where to go next

- The SPEC: section 3 for the language in full, sections 1 and 2 for the machine and its assembly, section 4 for program files, section 5 for the device.
- The sample programs in `core/samples/`, and the library on the demo page.
- The textbook, when it arrives with 1.0.0, takes the language from here to a full course.
