# ADR 0011: The LCD font is 5 by 7, and the displayable set is the machine's characters

Status: accepted (2027-01-01)

## Context

The LCD is a 156 by 7 dot matrix (SPEC section 1), and the canvas renderer of #21 must draw text on it: evaluation results, prompts and error names are all single lines of characters. A character cell of 6 dots - a 5-dot glyph and one spacing dot - divides the matrix exactly, giving 26 columns, the reference machine's own character count. The glyphs themselves become part of the machine's face: sample output, screenshots and the textbook of #53 will all show them, so changing the font later would change what the machine looks like everywhere at once.

## Decision

- Each character is a 5 by 7 glyph, stored as seven rows of five cells in `web/src/font.ts`, drawn at a 6-dot pitch for 26 columns. Text past the right edge is clipped, never wrapped; the matrix is a single line.
- The displayable set is the printable ASCII range from space (32) to underscore (95): digits, the punctuation the panel and the language use, and the uppercase letters. That is the whole of what the machine can produce: FUNDAMENTAL source is uppercase-canonical, values print as integers, lists and the fault names, and no lowercase or non-ASCII character can arise.
- Text is canonicalized to uppercase before drawing, exactly as the FUNDAMENTAL reader canonicalizes names (SPEC section 3), so any lowercase that reaches the display draws its uppercase glyph.
- A character outside the set draws as a solid block of 35 dots. On a machine display an unrepresentable character must be visible as one; a silent blank would make two different outputs look the same.
- Graphics need no second path: a plotted figure is a lit pattern over the same matrix, composed with the same pattern operations and drawn by the same renderer, which is what the plotter-facing work of 0.5.0 will build on.
- The renderer draws intensities through a contrast setting (1 is the identity) and sizes the canvas backing store from the element's CSS box at the device pixel ratio, so dots stay crisp on dense displays. Persistence stays the model of the spike: intensities step toward the current pattern by a fixed retention each frame, so changes ghost like a real matrix.
