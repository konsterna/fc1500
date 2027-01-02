## 6. Conformance vectors

Sections 1 and 2 fix the machine and its text form in prose. The conformance vectors pin them down in executable form: a set of small programs, each with the outcome the specification requires of it. An implementation conforms where it agrees with the vectors; where a vector and the prose disagree, one of them is wrong and the disagreement is a defect to be resolved, never silently tolerated. The vectors live in `conformance/`, at the repository root, published as a set in their own right with a guide for other implementations (the README in that directory); they are run by the `fc1500-vectors` runner. This section fixes their format.

### 6.1 The vector file

A vector is one UTF-8 text file, named with the extension `.vector`. It has two parts: a header of field lines, then a blank line, then the program text, verbatim, to the end of the file. The program is written in the functional assembly of section 2 and may itself contain blank lines and comments.

A field line is a key, a colon, and a value. Lines beginning with a semicolon are comments and may appear anywhere in the header. The fields are:

- `name` (required): the vector's name, unique within the set. A single line of plain text.
- `expect` (required): the required outcome, in one of the two forms of 6.2.
- `steps` (a non-negative integer): the exact number of reduction steps the run must take. Required when the expectation is a halt, and not permitted otherwise: a faulted run's outcome reports no step count (1.4), so there would be nothing to compare.
- `cells` (a non-negative integer): the exact number of heap cells in use when the machine halts. Optional; when present, it is compared exactly. Not permitted when the expectation is a fault, for the reason given under `steps`.
- `step-budget` (a positive integer): the run's step budget (1.4), overriding the runner's default of no step budget.
- `cell-budget` (a positive integer): the run's cell budget (1.2), overriding the default budget of 1300 cells.
- `clock` (an integer from 0 to 86399): the run's clock reading (1.4), the seconds since midnight the machine's clock showed when the run began. The default is 0. A value outside that range is malformed: no run begins with such a reading.
- `sounds` (pitch:length pairs, separated by spaces): the sound events the run must record, in order (1.4). Optional; when present, it is compared exactly. Not permitted when the expectation is a fault: a faulted run reports the fault alone (1.4), so there would be nothing to compare.
- `picture` (seven integers, separated by spaces): the row masks of the picture the run must be shown (1.4). Optional; when present, it is compared exactly, and a run that was shown no picture disagrees with any present field. Not permitted when the expectation is a fault, for the reason given under `sounds`.
- `canonical` (the word `true`): the program text is in the canonical form of 2.5, and the runner checks it: the disassembly of the assembled program must equal the program text exactly. Optional; any other value is malformed. This field is how the disassembler contract of 2.5 is pinned by the suite.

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

The runner takes vector files and directories on its command line; a directory contributes every `.vector` file in it, in name order. It assembles and runs each vector's program under the vector's budgets, compares the outcome as 6.2 prescribes - and, for a vector with the `canonical` field, its program text as 6.1 prescribes - and prints one line per vector — its name, and whether it passed or how it failed — followed by a summary. Its exit status is zero when every vector passes, 1 when a vector fails, and 2 when a file is not a vector at all (6.1), so the suite can gate a build and a broken file is told apart from a failing machine. Running the whole set is part of this project's continuous integration.

The initial set covers arithmetic (including the floor semantics of DIV and REM and the operand order of SUB), the literal forms, pairs and lists, structural equality, conditionals, closures as values, higher-order application, recursion, tail-recursive loops, garbage collection under a small cell budget, and the principal faults: division by zero, CAR of a non-pair, applying a non-closure, and the two budget faults.
