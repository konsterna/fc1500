# Architecture decision records

Hard-to-reverse or surprising decisions are recorded here, one decision per file, numbered `NNNN-short-title.md`.

- [0001](0001-product-name.md) - The product is the FLAT FC-1500, an homage to the SHARP PC-1500
- [0002](0002-machine-secd-lineage.md) - The reduction machine is in the SECD lineage
- [0003](0003-role-of-foundation.md) - FOUNDATION is the built-in language; the assembly is a first-class target
- [0004](0004-rendering-split.md) - Rendering split: LCD and plotter on Canvas, body and keys in SVG
- [0005](0005-independent-versioning.md) - Four independent SemVer streams; 1.0.0 is the specification freeze
- [0006](0006-explicit-heap.md) - The machine has an explicit heap; pair and closure values are references
- [0007](0007-language-name.md) - The built-in language is named FUNDAMENTAL
- [0008](0008-lint-carve-outs.md) - Lint rule carve-outs live in the configuration, with their rationale
- [0009](0009-dictionary-passing.md) - The compiler passes the dictionary explicitly and curries definition calls
- [0010](0010-keyboard-layout-reference.md) - The keyboard follows the export SHARP PC-1500, read as a machine of a FUNDAMENTAL-only world
- [0011](0011-lcd-font.md) - The LCD font is 5 by 7, and the displayable set is the machine's characters
- [0012](0012-shell-bridge.md) - The shell bridge is a separate Haskell program exposing three synchronous functions
- [0013](0013-inspector-replay.md) - The inspector replays the program from its initial state
- [0014](0014-spec-layout.md) - The specification is split into one file per section
