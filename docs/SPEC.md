# FC-1500 specification

This document is the entry point for the specifications of the FLAT FC-1500, the FUNDAMENTAL language, the functional assembly and the program file format.

Versions of the four streams (ADR 0005): implementation 0.7.0; assembly specification 0.2.0 (sections 1 and 2); FUNDAMENTAL language specification 0.2.0 (section 3); file format 0.1.0 (section 4). Each section is filled in by the milestone that owns it, before the implementation that depends on it. As of milestone 0.7.0 the six sections are complete and stand as the v1 candidates: the text the 1.0.0 freeze adopts, section by section, is this text, amended only where a defect is found and recorded, and by the additions of milestone 0.8.0, which closes the gaps the pre-freeze review against the reference machine found — the clock (sections 1, 2, 3 and 5) among them.

The founding decisions behind this specification are recorded as ADRs: the product name and homage (ADR 0001), the SECD machine (ADR 0002), the role of FUNDAMENTAL and the file format (ADR 0003), the rendering split (ADR 0004), and the independent versioning of the implementation, this specification's language and assembly parts, and the file format (ADR 0005).

## Sections

The specification is split into one file per section under [docs/spec/](spec/), so that a single section can be read on its own (ADR 0014). Section numbers are stable and are how the specification is cited everywhere else.

- [1. The machine](spec/1-machine.md) - the SECD-lineage reduction machine: values, the heap, the transition rules, budgets and faults.
- [2. The functional assembly](spec/2-assembly.md) - the assembly text format, the assembler and disassembler, and the instruction reference.
- [3. The FUNDAMENTAL language](spec/3-fundamental.md) - the language: definitions, expressions, the dictionary, the error classes and the standard prelude.
- [4. The program file format](spec/4-file-format.md) - how programs are stored and exchanged as text.
- [5. The device](spec/5-device.md) - the device shell: the display, power, the modes, the keyboard and the inspector.
- [6. Conformance vectors](spec/6-conformance.md) - the vector file format and the expectations a conforming implementation must meet.
