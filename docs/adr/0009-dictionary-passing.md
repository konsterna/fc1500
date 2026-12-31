# ADR 0009: The compiler passes the dictionary explicitly and curries definition calls

Status: accepted, 2027-01-01.

## Context

The machine of SPEC section 1 constrains how a set of mutually recursive definitions can be compiled. AP extends the environment by exactly one value, so a call binds one argument at a time. RAP ties exactly one recursive knot: it replaces the head dummy of one closure's environment with that closure itself, which is enough for a single self-recursive function (as in the assembly's worked examples) but not for a dictionary of definitions that refer to one another in any order, as SPEC 3.6 requires. The compiler of issue #17 had to choose a convention that gives every definition access to every other within these limits.

## Decision

- The compiled program first builds the dictionary as one list value, in name order: one closure per definition. A DEF's closure is a chain of curried closures (below); a LET's closure is a thunk whose body is the LET's expression.
- The dictionary list is passed explicitly. A definition call evaluates its arguments left to right, then applies the definition's first closure to the dictionary list, and then to the arguments one AP at a time, last argument first, so that in the body the parameters sit at environment indices 0 to k-1 in declaration order and the dictionary at index k. A LET reference applies the LET's thunk to the dictionary, so a LET body is evaluated at each use, in dictionary scope, and never when unused — the observable reading of SPEC 3.6's "using the name evaluates the expression at that point".
- A reference to a definition inside any body loads the dictionary from its known index and walks the list to the definition's slot; nothing is resolved through the caller's local values, so a parameter shadowing a dictionary name (SPEC 3.6) cannot capture a definition's own references.
- Dictionary errors are reported for the compiled expression and the definitions it reaches, as SPEC 3.7 prescribes; a definition with an error that nothing reaches still occupies its slot, holding a closure that is never applied.

## Rejected

- One DUM/RAP pair per definition, nesting the definitions. RAP patches the dummy with the applied closure itself, so each nesting level would bind its name to the continuation closure rather than to the definition; and an order would have to be chosen, while SPEC 3.6 lets definitions refer to one another in any order, including mutually.
- Compiling LET definitions by substitution into their use sites. A substituted body would resolve its names in the use site's scope, so a parameter of an enclosing DEF could capture them; and a shared LET body would be compiled once per use for no benefit, since the thunk already gives the specified evaluate-at-each-use behavior.
- An argument list for multi-parameter calls, built with CONS. The machine's CONS takes its head from the top of the stack, so the arguments, evaluated left to right, cannot be CONSed into a list in order without an intermediate reversal the instruction set has no operation for; currying binds them one at a time instead, in the order the stack already holds them.
