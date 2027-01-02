# ADR 0017: The inspector's program text is edited in CodeMirror 6

Status: accepted (2027-01-02)

## Context

The inspector's program was edited in a plain text area. Styling could make it read as lines of code (exact line height, a rule under every line), but it could not give the text an editor's substance: no syntax colors, no line numbers, no undo history worthy of the name. The owner considered the editor libraries and chose CodeMirror 6.

The alternatives, on the record: Monaco is the editor inside VS Code, and thematically tempting for a workbench in that style, but it is several megabytes with web workers to wire, disproportionate for a program text of a few dozen lines - and its current release (0.58.0, published 2027-01-01) sits inside this repository's three-day supply-chain quarantine. Ace is of an older generation. Keeping the text area costs nothing and gives nothing more.

## Decision

- The program editor is CodeMirror 6, taken as four modular packages at exact pins under the repository's supply-chain rules: @codemirror/state 6.7.6, @codemirror/view 6.44.5, @codemirror/language 6.13.1, @codemirror/commands 6.11.2, plus @lezer/highlight 1.2.5, which the highlight definitions import directly. All were published well before the quarantine window. The umbrella `codemirror` package is not used; the basic setup is composed from the four.
- The editor factory is a shell module, web/src/sourceeditor.ts, on the ADR 0008 conditions (stateful DOM code): it joins the ESLint carve-out and the coverage exclusion like the other mounts.
- The panel's contract is unchanged. The editor is told the initial program and reports the full text when an edit commits, and a commit is the editor losing focus - the same point the text area's change event marked. The listing and the run follow the committed text; every control keeps its id and behavior; SPEC 5.7 names the controls, not the widget, and is untouched.
- The assembly's colors come from a small stream language definition over the section 2 grammar: a label at a line's start, the instruction mnemonics, the literals true / false / nil and integers, text literals, and comments from ; outside strings. Highlighting is presentation only; the assembler remains the one judge of the text.
- The editor's theme is the pane's own palette, so the editor reads as part of the workbench rather than a guest in it: the dark editor surface, line-number gutter, accent caret and selection, the current line faintly lit.
- One interaction follows from the editor's nature and is fixed in the same change: its surface is a content-editable element, not a form field, so the device keyboard handler's form-field exemption did not cover it and typing a program would have typed into the machine. The handler now exempts content-editable targets as well.
- The panel's other assembly texts take the same form, read-only and without line numbers: the control register and the program listing are code views over the same language definition and highlight style, the listing's current instruction standing out as a marked line in place of the hand-built line elements. The stack, environment and frame registers stay as they are - they are expandable value trees, not texts.

## Consequences

- The web shell has its second runtime dependency family, after dockview (ADR 0016). The editor is the largest single piece of it; the bundle grows by the editor's weight, which the modular package set keeps to what the panel uses.
- Editing is richer than the specification needs - the editor would serve a much larger text - but the program pane is where a visitor spends their attention, and the cost is paid once, in the bundle, not per program.
- The browser scenario drives the editor as a visitor does: click into it, select all, type, and click away to commit.
