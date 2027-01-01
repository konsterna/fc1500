/**
 * The plotter's paper (SPEC 5.9): the lines printed so
 * far, in order. Printing appends; a new sheet is the
 * empty paper again. The canvas rendering lives in
 * main.ts; this module is the paper itself, kept pure so
 * the print order is testable without a canvas.
 */

/** The lines on the sheet, oldest first. */
export type Paper = readonly string[];

/** A fresh sheet. */
export const EMPTY_PAPER: Paper = [];

/**
 * Prints a text onto the paper: its lines, appended after
 * the lines already there. A trailing newline ends the
 * last line rather than adding a blank one, and printing
 * an empty text prints nothing.
 */
export const appendText = (paper: Paper, text: string): Paper => {
  const segments = text.split('\n');
  const lines = segments[segments.length - 1] === '' ? segments.slice(0, -1) : segments;
  return [...paper, ...lines];
};
