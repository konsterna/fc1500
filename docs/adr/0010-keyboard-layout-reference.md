# ADR 0010: The keyboard follows the export SHARP PC-1500, read as a machine of a FUNDAMENTAL-only world

Status: accepted, 2027-01-01.

## Context

The device mock of #11 was a 42-key impression. Issue #20 replaces it with the real keyboard, and the two candidate references disagree in detail. The SHARP PC-1500 (in its export, international form) and the Tandy TRS-80 PC-2 share the hardware platform and the 64-key matrix printed in the service manual, but they differ in the function row's order, in where the = key and the cursor keys sit, in an ENT key the SHARP does not have, and in inverted key tones between the letter and numeric areas. The homage target is the SHARP machine (ADR 0001), and the reference photographs used for the palette in #11 are of the SHARP, so a choice had to be recorded. A second question was what the printed legends mean for a machine whose language is FUNDAMENTAL: on the international machine the panel prints symbols and operation words, and the language's keyword entry lived on the slide-in templates, so there is no panel text to translate word for word.

## Decision

- The SHARP export PC-1500 is the authoritative reference where the variants differ; the PC-2 serves as a cross-check. The keyboard has 65 keys: the 64 matrix keys of the service manual plus ON/BREAK outside the matrix, reconciled key by key against photographs of the export machine. The function row runs DEF, F1 to F6 (with the panel legends !, ", #, $, % and &), SHIFT, OFF, ON. The main block is a 15-column grid: rows 2 and 3 leave column 10 empty, the cursor keys are split between row 4 (up and down, between SPACE and ENTER) and the right-hand column (left and right, with the panel legends DEL and INS), and the numeric pad's bottom row is 0, the decimal point, = and +. Key tones follow the SHARP: dark letter keys, light numeric and operator keys, an orange SHIFT and a red CL.
- The device is read as a machine of a world in which FUNDAMENTAL is the only language there has ever been, not as a PC-1500 with its language swapped. Nothing printed on the body is a translation of a BASIC artifact. The symbol legends and operation words are the machine's own and stay as the reference prints them; where language words appear — the function-key strip and the RESERVE assignments of #22 — they are FUNDAMENTAL's words, natively.
- The F1 to F6 key tops carry their numbers, as on the PC-2; the SHARP leaves those tops to its slide-in template. In #22 the tops will show the current RESERVE assignment instead, which is the web counterpart of the template.
- Every key is a focusable button in the tab order and can be activated with Enter or Space, and the character and named keys also answer to their physical counterparts through a mapping table keyed by KeyboardEvent.key (letters, digits, the symbol keys, Enter, Escape for CL, the arrow keys, the function keys, Backspace and Delete for the DEL key). The remaining keys — OFF, ON, DEF, MODE, SML, RCL and the up-down key — are pointer and focus keys in this milestone; inventing letter or function-key combinations for them would be invention, not homage. Press state is visual only; what a key does arrives with the modes in #22.
- Geometry keeps the body's proportions: the viewBox is 1170 by 516, the body's 195 by 86 at six units per millimeter, and the LCD dot window keeps the roughly 22:1 aspect of the 156 by 7 matrix inside a bezel proportioned from the photographs.

## Rejected

- The PC-2 arrangement where it differs from the SHARP. It is a sibling badge variant of the same platform, not the homage target, and following it would contradict the palette reference the owner supplied.
- A merged layout taking the clearest features of both variants. No real machine ever had it, and the project's rule for the body is fidelity to one reference, thoroughly.
- Replacing the panel's symbol legends with FUNDAMENTAL keywords. The reference prints no language keywords on the panel, so there is nothing to replace; the language's presence on the body belongs to the function-key strip, where the reference itself puts user-defined words.
