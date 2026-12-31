# ADR 0007: The built-in language is named FUNDAMENTAL

Status: accepted, 2026-12-31.

## Context

ADR 0003 named the built-in language FOUNDATION. Two problems
with that name surfaced before any of the language existed:

- FOUNDATION is a noun, and it reads as the name of a product
  or a framework; it also collides with well-known frameworks
  and products that already carry it. The built-in language of
  the reference machine, BASIC, is a plain adjective that
  became a name by use. The language in the BASIC slot of a
  functional machine wants the same kind of name.
- The rename is cheap exactly now. SPEC section 3 is still a
  placeholder and no parser, compiler or tutorial code exists
  yet; once milestone 0.3.0 starts, the name would be spread
  through code, tests and teaching material, and every later
  change would cost more than this one.

## Decision

- The built-in language is named **FUNDAMENTAL**. Every
  reference to FOUNDATION in the repository — the
  specification, the README, earlier ADRs, code comments —
  reads as FUNDAMENTAL from this change on.
- ADR 0003 keeps its original text as the record of the
  decision it made, with an amendment note pointing here, and
  its file name is unchanged so existing links keep working.
- The name keeps the F alliteration of the product line:
  FLAT, FC-1500, FUNDAMENTAL.
- Like BASIC, the name is an expansion: **FUNDAMENTAL** reads
  **Functional Definition And Mathematical Expression
  Notation Teaching Aid Language** (FUN = Functional; each
  remaining letter is one word).

## Rejected

- Keeping FOUNDATION. The collision and the noun-shaped name
  do not improve with time, and the cost of the change only
  grows once the language is implemented.
- A coined or abbreviated name. The slot calls for an ordinary
  word, as BASIC was; an invented brand would fight the
  homage.
