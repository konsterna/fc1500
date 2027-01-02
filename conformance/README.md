# FC-1500 conformance vectors

This directory is the conformance suite for the FLAT FC-1500's reduction machine and functional assembly, published so that an implementation other than the reference one in this repository can be checked against the same expectations. The vectors are the executable form of the specification: sections 1 and 2 of the SPEC ([docs/SPEC.md](../docs/SPEC.md), sections in [docs/spec/](../docs/spec/)) fix the machine and its text form in prose, and section 6 fixes this vector format. An implementation conforms where it agrees with the vectors; where a vector and the prose disagree, one of them is wrong and the disagreement is a defect to be resolved, never silently tolerated (SPEC 6).

## Checking an implementation against the set

For each `.vector` file, in name order:

1. Read the header fields up to the first blank line (SPEC 6.1): the vector's `name`, its `expect` outcome, the exact `steps` and `cells` where given, the `step-budget` and `cell-budget` overrides where given, and the `clock` reading where given, the `sounds` log where given, and the `picture` where given. A file whose header is malformed is not a vector at all.
2. Assemble the program text that follows the blank line, under the assembly rules of SPEC section 2.
3. Run the program on your machine (SPEC section 1) under the vector's budgets - the cell budget of 1.2, default 1300, and no step budget, unless the header overrides them.
4. Compare the outcome as SPEC 6.2 prescribes: a halted value in the notation of 6.2 (a closure is named opaquely, as `<closure>`), or a fault named by its constructor only, never its payload; and, where the header gives them, the exact step count and the exact number of cells in use at the halt. Step counting is part of the specification: one step per executed instruction, STOP and a faulting instruction included (SPEC 1.4).

A runner in the shape of SPEC 6.3 - one line per vector, a summary, exit status 0 when every vector passes, 1 when a vector fails, 2 when a file is not a vector - makes the suite usable as a build gate. This repository's own runner is the Haskell program `fc1500-vectors` in [core/](../core/); it runs this set against the reference implementation (`cabal run fc1500-vectors -- <path to this directory>` from `core/`), and the reference implementation's test suite runs the same files, so the set is exercised continuously.

Each vector file opens with a comment saying what it pins and why; the header comment is part of the vector's documentation, not of its program.

## The set

| File | Name | What it pins |
| --- | --- | --- |
| `01-arith-add.vector` | arith-add | Addition, and the step accounting of SPEC 1.4 |
| `02-arith-div-floor.vector` | arith-div-floor | DIV is floor division: -7 / 2 is -4, not -3 |
| `03-arith-rem-floor.vector` | arith-rem-floor | REM is the remainder of floor division and takes the divisor's sign |
| `04-arith-sub-order.vector` | arith-sub-order | The deeper stack value is the left operand |
| `05-literal-text.vector` | literal-text | A text literal halts as itself |
| `06-compare-lt.vector` | compare-lt | LT compares two integers, the deeper one on the left |
| `07-list-car.vector` | list-car | A list is built tail first; CAR takes its head; the cells in use at the halt |
| `08-list-cdr-car.vector` | list-cdr-car | CDR then CAR projects the second element |
| `09-list-eq.vector` | list-eq | EQ is structural: two separately built lists with equal components are equal |
| `10-sel-true.vector` | sel-true | SEL takes the first branch on true, and JOIN resumes after the SEL |
| `11-sel-false.vector` | sel-false | SEL takes the second branch on false |
| `12-closure-value.vector` | closure-value | A program may halt with a closure, named opaquely in the expectation |
| `13-higher-order-twice.vector` | higher-order-twice | Higher-order application: a function applied to a function |
| `14-factorial.vector` | factorial | Recursion through DUM and RAP, with exact step and cell counts |
| `15-tail-countdown.vector` | tail-countdown | A tail-recursive loop and its step accounting |
| `16-list-sum.vector` | list-sum | The list sum of SPEC 2.7, with exact step counts |
| `17-gc-waste.vector` | gc-waste | Garbage collection under pressure: a run whose garbage is collected completes in a small heap |
| `18-atom-pair.vector` | atom-pair | ATOM is false of a pair |
| `19-fault-div-zero.vector` | fault-div-zero | Division by zero faults, as DivisionByZero |
| `20-fault-car.vector` | fault-car | CAR of a non-pair faults; the expectation names the constructor only |
| `21-fault-apply.vector` | fault-apply | Applying a non-closure faults |
| `22-fault-step-budget.vector` | fault-step-budget | Unbounded recursion against a step budget faults, as StepBudgetExhausted |
| `23-fault-cell-budget.vector` | fault-cell-budget | A live list that outgrows a small cell budget faults, as CellBudgetExhausted |
| `24-clock-time.vector` | clock-time | The clock reading is a run input (SPEC 1.4): TIME pushes the reading the `clock` field states |
| `25-clock-hour.vector` | clock-hour | The reading is an ordinary integer: 45296 seconds since midnight divide into 12 hours |
| `26-sound-beep.vector` | sound-beep | BEEP records a sound event in the run's log (SPEC 1.4) and pushes nothing |
| `27-sound-two.vector` | sound-two | Two sound events, reported in the order they execute |
| `28-picture-dot.vector` | picture-dot | SHOW records the run's picture (SPEC 1.4) and leaves the value on the stack |
| `29-picture-not.vector` | picture-not | SHOW of a value that is not a picture faults with NotAPicture |

## Version and license

The set pins the assembly specification 0.1.0 (SPEC sections 1 and 2), which stands as a v1 candidate as of implementation 0.6.0. Until the specifications freeze at 1.0.0, the set carries no compatibility guarantee: a change to the specification is accompanied by the change to any vector it affects, and the repository's history records both. The vectors are covered by the repository's MIT license ([LICENSE](../LICENSE)).
