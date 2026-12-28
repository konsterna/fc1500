# FC-1500 specification

This document is the entry point for the specifications of the
FLAT FC-1500, the FOUNDATION language, the functional assembly and
the program file format.

Status: skeleton. The sections below are placeholders; each is
filled in by the milestone that owns it, before the implementation
that depends on it.

The founding decisions behind this specification are recorded as
ADRs: the product name and homage (ADR 0001), the SECD machine
(ADR 0002), the role of FOUNDATION and the file format (ADR 0003),
the rendering split (ADR 0004), and the independent versioning of
the implementation, this specification's language and assembly
parts, and the file format (ADR 0005).

## 1. The machine

Placeholder. The reduction machine (SECD lineage), its value
representation, the heap cell budget and garbage collection, and
the reduction step counter. Owner: milestone 0.2.0, completed in
0.6.0.

## 2. The functional assembly

Placeholder. The instruction set, the assembly text format, and
the assembler/disassembler contract. Owner: milestone 0.2.0,
completed in 0.6.0.

## 3. The FOUNDATION language

Placeholder. Expressions, conditional expressions, recursive
definitions, list operations, numbers and strings, and the
standard prelude. A program is a set of definitions. Owner:
milestone 0.3.0, completed in 0.6.0.

## 4. The program file format

Placeholder. The file format is FOUNDATION source text itself,
imported and exported verbatim. Owner: milestone 0.5.0.

## 5. The device

Placeholder. The LCD (156 x 7 dots), the keyboard, the modes
(RUN, DEF, RESERVE), the plotter peripheral and the heap
expansion module. Owner: milestones 0.4.0 and 0.5.0.
