## 5. The device

The device is the shell around the machine of section 1: the LCD (156 x 7 dots), the keyboard of ADR 0010, the modes (RUN, DEF, RESERVE) and the power keys, and the shell's own instruments and peripherals - the inspector (5.7), the heap expansion module (5.8) and the plotter (5.9).

### 5.1 The display

The LCD shows one line of 26 characters in the font of ADR 0011. What the line shows is one of: the mode's readiness text (5.3) when the input line is empty, the input line being edited, or a message - a result or an error - after ENTER. A line longer than 26 characters is windowed: an input line is shown so the cursor stays visible, a message from its first character.

The dot line sits in the lower part of the glass, with margins on every side. Along the top of the glass, above the dot line, runs a strip of fixed annunciator segments: BUSY, SHIFT, RUN, DEF, RESERVE - only what this machine has (there are no angle units, because FUNDAMENTAL has no trigonometry, and no lowercase mark, because its source is uppercase-only). While the power is on, exactly one of RUN, DEF, RESERVE is lit, naming the mode; SHIFT is lit while the shift latch holds (5.3); BUSY is lit while the machine evaluates, and during the power-on self test (5.2). While the power is off the whole glass is dark, the segments showing only as the faint ghosts printed in the glass.

A value is displayed in the notation of 6.2, with the boolean and nil literals in the display's uppercase canonical form: an integer in decimal, `TRUE`, `FALSE`, `NIL`, a text value as a quoted literal with the escapes of 2.1, `(v1 v2 ... vn)` for a list, `(v1 . v2)` for a pair that is not a list, and `<CLOSURE>` for a closure. The notation preserves a text value's letters as they are; the glass does not - the font has no lowercase forms (ADR 0011), so a letter of a text value shows on the glass in its uppercase form.

### 5.2 Power

The device starts off: the display is dark and no key acts except ON. ON lights every dot briefly (the power-on self test) and puts the device in RUN mode with an empty input line. OFF clears the display, the input line and the mode (the next power-on starts in RUN); definitions entered in DEF and assignments made in RESERVE are retained across power-off, as the panel's HEAP SAFE GUARD print promises. Retention is for the session: reloading the page starts with the standard prelude only.

### 5.3 Modes and editing

MODE cycles the modes in the order RUN, DEF, RESERVE. The DEF key selects DEF mode directly. The readiness text of an empty input line names the mode: `RUN READY`, `DEF READY`, or, in RESERVE before a function key is chosen, `RESERVE: SELECT KEY`.

The input line is edited with the keyboard. A character key inserts its character at the cursor; SHIFT latches for the next key and gives the shifted character printed above the key on the panel - `<` and `>` on the parentheses, `,` on the minus key, and the rest as ADR 0010 transcribes them. The left and right keys move the cursor; SHIFT with the left key deletes the character before the cursor, SHIFT with the right key inserts a space at the cursor (the panel's DEL and INS). CL clears the input line. An evaluation result or error stays on the display until a key is pressed. Any key press dismisses it: a character key - and an assigned function key in RUN, which types a name (5.6) - starts a fresh line, and every other key returns to the line that produced the message and then does its own work on it, so MODE both dismisses the message and changes the mode.

### 5.4 RUN mode

ENTER evaluates the input line as a FUNDAMENTAL expression (3.1) against the dictionary of the standard prelude and the definitions entered in DEF, under the configuration the expansion module selects (5.8). The display shows the value (5.1), or the error: a text error as `TEXT ERROR <line>:<column> <message>`, a dictionary or entry error (3.7) as `ERROR: ` followed by the error's own words (for example `ERROR: UNDEFINED NAME FOO`, `ERROR: FACT TAKES 1, GOT 2`), and a machine fault as `ERROR: ` followed by the fault's display name (for example `ERROR: DIVISION BY ZERO`, `ERROR: HEAP FULL` for the cell budget of 1.2). The exact display texts are fixed by the core's display module and its tests.

### 5.5 DEF mode

ENTER enters the input line as one definition (3.1). A line that is not exactly one definition, a text error, or an entry error (3.7) is displayed as the error and nothing is entered. On success the display shows `<NAME> DEFINED` and the definition is in the dictionary from then on; redefining a name replaces it wholesale (3.6), the standard prelude included (3.8).

### 5.6 RESERVE mode

In RESERVE mode, pressing one of F1 to F6 selects that function key, and the display prompts `F<n>=` for a name. ENTER assigns the name to the key when the name is defined in the current dictionary, and shows `F<n> = <NAME>`; an undefined name is displayed as the error and changes nothing, and an empty name clears the assignment. In RUN mode, pressing an assigned function key types its name into the input line, so a definition is called by key and completed by hand. The function keys show their assignments on their tops in place of F1 to F6 - the shell's counterpart of the reference machine's slide-in template.

### 5.7 The inspector

Beside the device, the shell carries an inspector panel for assembly programs (section 2). The panel holds a program text, which the user may edit; loading it assembles the text, and an assembly error is shown in place of a state. For an assembled program the panel shows the machine's four registers S, E, C and D, the number of heap cells in use, and the step count, all in the display forms of this section: stack and environment values in the notation of 6.2, the control list as instruction lines with nested code in parentheses, and each dump frame as one line naming its kind, its saved stack and environment, and the head of its control list.

The controls are Step, Run, Pause and Reset. Step advances the machine by one instruction; Run advances it at a fixed pace until Pause, a halt or a fault; Reset returns to the initial state. The states shown are the machine's own, produced by the step function of section 1 - the same function the conformance runner of section 6 is built on - so stepping a program in the inspector passes through exactly the states the runner passes through. On a fault the panel shows the state before the faulting instruction, with the step count including that instruction, since an executed instruction counts even when it faults (1.4). The panel is a teaching instrument, not part of the machine: it has no effect on the device session of 5.2 to 5.6, and the machine has no knowledge of it.

### 5.8 The heap expansion module

The reference machine took plug-in memory modules that enlarged its user area; the FC-1500's counterpart is a heap expansion module. Fitted, it raises the cell budget (1.2) from the default 1300 cells to 5200 cells - four times the built-in heap. Nothing else changes: the step counting, the garbage collection and every other rule of section 1 are exactly as they are without the module, and a run that fits in the built-in heap gives the same outcome, the same steps and the same cells in use with the module fitted. The module only decides where the heap-full fault (1.4) falls.

Fitting and removing the module are operations of the shell around the device, like the program file load (4.3): no key on the device performs them. The module may be fitted or removed at any time, with the power on or off; the change takes effect from the next evaluation, in RUN (5.4) and in the inspector (5.7) alike, which both run under the configuration the module selects. The session is otherwise untouched - definitions, RESERVE assignments and the input line all survive a change - and the display reports the change with `MODULE FITTED: 5200 CELLS` or `MODULE REMOVED: 1300 CELLS`.

### 5.9 The plotter

The reference machine docked into a printer and plotter unit that put programs and results on paper; the FC-1500's counterpart is the plotter panel of the shell. The panel carries a sheet of paper, an expression field, and three controls: Print tree, Print trace and New sheet. Printing appends lines to the sheet; New sheet clears it. The plotter is an instrument of the shell, like the inspector (5.7): it has no effect on the device session, and the machine has no knowledge of it.

Print tree prints the tree of the expression in the field - its reading under section 3, drawn as lines of text. Each node of the tree is one line, indented two spaces per level below its parent, and a node's line is: a literal as it is written (a text literal in the notation of 2.1), TRUE, FALSE or NIL; a name as written; for an application, the applied name, with the arguments as its children in order; for an infix operation, the operator in its canonical form (3.5), with the left and right operands as its children; for unary minus, `-`, with the operand as its child; for NOT, `NOT`, with the operand as its child; for a conditional, `IF`, with the condition, the then-branch and the else-branch as its children in that order. An expression that does not read prints the text error line (5.4) on the paper instead of a tree.

Print trace prints the reduction trace of the expression in the field, evaluated against the device session's current definitions, under the configuration the expansion module selects (5.8). One line is printed per step, starting at step 0: the step count, the head instruction of the control list named by its mnemonic alone - except LDC, which keeps its value - and the top of the stack in the notation of 6.2, or `-` when the stack is empty. The states are the machine's own, produced by the step function of section 1, exactly as in the inspector. When the run halts, a last line `HALT <value>` is printed, with the value in display form; when it faults, the fault's display line (5.4) is printed. A run that has not ended after 200 steps is cut there, with the last line `... TRUNCATED AT 200 STEPS`. An expression that does not read, or whose definitions do not compile (3.7), prints the error line on the paper instead of a trace.

### 5.10 The getting-started guide

Beside the device, the shell carries a getting-started guide: a short sequence of steps - power, a first evaluation, a first definition, its evaluation, a RESERVE assignment, and a call by function key - each with a button that performs the step for the reader. A step is performed through the device's own key handling, as a sequence of key presses and typed text, so the session the guide builds is an ordinary session, indistinguishable from one built by hand, and the reader can continue from it by hand at any point. The steps are written to be worked through in order from a freshly loaded page. The guide is an instrument of the shell, like the inspector (5.7): it holds no state of its own, and the machine has no knowledge of it. The tutorial document (docs/tutorial.md) is the same session in prose, taken further.

### 5.11 Accessibility

The device is operable and readable without a pointer and without sight of the dots. Every drawn key is a button to assistive technology: it is focusable in the keyboard order, its name is its printed label, a visible focus indication marks it while it holds the focus, and pressing ENTER or SPACE while it is focused presses the key, exactly as a pointer press does - after which it lets go of the focus, so that following character keys type into the session rather than activating keys. The physical keyboard drives the machine as it always has (5.3), independently of where the focus rests. The display's current line (5.1) is exposed as text - the same text the shell keeps for the line - and announced as it changes, so a result or an error is spoken as it appears; the plotter's paper is exposed as its text in the same way. The shell's panels use the platform's native controls - buttons, text fields, a checkbox - under their own names.
