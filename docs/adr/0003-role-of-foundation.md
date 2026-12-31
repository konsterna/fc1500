# ADR 0003: FOUNDATION is the built-in language; the assembly is a first-class target

Status: accepted, 2026-12-29.

## Context

Pocket computers of the reference era shipped with a built-in
language in ROM: on the PC-1500 that language was BASIC, and the
machine was, for most owners, that language. The FC-1500 needs
the equivalent for a functional machine: the language a user
meets first, in which the sample programs are written and which
the modes of the device (definition entry, evaluation, function
keys) are organised around.

Below that language sits the functional assembly (ADR 0002's
machine made programmable). The two layers need a defined
relationship, or the project drifts into being only a language
with an invisible implementation.

## Decision

- The built-in language is **FOUNDATION**. A FOUNDATION program
  is a **set of definitions**, not a sequence of numbered lines:
  expressions, conditional expressions and recursive function
  definitions, with numbers, strings and lists. There is no
  assignment and no statement sequencing in the language.
- FOUNDATION **compiles to the functional assembly**, and the
  assembly is a first-class target, not an internal detail.
  Users can inspect the compiled form, write assembly directly,
  and assemble and disassemble with the shipped tools. The
  compiler's output is specified behaviour (SPEC section 3), so
  two conforming compilers produce the same assembly for the
  same program.
- The device modes mirror the language: one mode enters and
  edits definitions, one evaluates expressions against them, and
  one binds definitions to the function keys.
- **The program file format is FOUNDATION source text itself**,
  imported and exported verbatim (SPEC section 4). There is no
  wrapper format and no serialised machine state in a program
  file: what you save is the text you wrote, and loading it is
  parsing and compiling that text again. Round-trip fidelity
  (save, load, save gives identical text) is tested behaviour.

## Rejected

- A BASIC-shaped language with functional extensions. Line
  numbers, GOTOs and assignment are the procedural model this
  machine exists to replace; dressing them in parentheses would
  make the homage incoherent.
- FOUNDATION as the only layer, with the assembly kept private.
  The assembly is half of the project's claim (a functional
  machine, not just a functional language), and the step-counted
  SECD behaviour can only be programmed and tested directly at
  that layer.
- A separate data format for saved programs (JSON or a binary
  image). A wrapper would need its own versioning story and
  would hide the program from its owner; the source text is
  already a complete, human-readable format.

## Amendment (2026-12-31)

The language is renamed **FUNDAMENTAL** by ADR 0007. The text
above is the original record of this decision; read FOUNDATION
as FUNDAMENTAL throughout.
