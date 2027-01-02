/**
 * The LCD as pure data: a 156 x 7 dot matrix, the lit patterns
 * that text and graphics compose into frames, and the
 * persistence mathematics that makes dots fade instead of
 * switching off.
 *
 * Nothing here touches the DOM. The shell (main.ts) owns the
 * canvas; this module owns what a frame means, so the fade the
 * device promises is unit-testable without a browser.
 */

import { glyphFor } from './font';

/** Dots across the LCD. */
export const LCD_WIDTH = 156;

/** Dots down the LCD. */
export const LCD_HEIGHT = 7;

/** Total dots on the LCD. */
export const LCD_DOTS = LCD_WIDTH * LCD_HEIGHT;

/**
 * Brightness of every dot, one value per dot in row-major order,
 * each between 0 (fully faded) and 1 (fully lit).
 */
export type Intensities = readonly number[];

/** Every dot fully lit: the test pattern's steady state. */
export const allLit = (): Intensities =>
  Array.from({ length: LCD_DOTS }, () => 1);

/** Every dot fully faded. */
export const allDark = (): Intensities =>
  Array.from({ length: LCD_DOTS }, () => 0);

/** The index of dot (x, y) in an Intensities array. */
export const dotIndex = (x: number, y: number): number => y * LCD_WIDTH + x;

/**
 * One persistence step: every intensity moves toward the target
 * (1 for dots the pattern lights, 0 for the rest) by the given
 * retention. A dot at full brightness with target 0 keeps
 * `retention` of its brightness per step, which is what makes
 * the fade gradual; a dot driven toward 1 rises by the
 * complementary fraction, so lighting looks near-instant next
 * to the slow fade.
 */
export const stepIntensities = (
  current: Intensities,
  lit: readonly boolean[],
  retention: number,
): Intensities =>
  current.map((value, index) => {
    const target = lit[index] === true ? 1 : 0;
    return target + (value - target) * retention;
  });

/** The brightest dot in the frame; 0 when fully faded. */
export const peakIntensity = (intensities: Intensities): number =>
  intensities.reduce((peak, value) => Math.max(peak, value), 0);

/**
 * A frame as the machine sets it: one boolean per dot, lit or
 * not, in the same row-major order as Intensities. Patterns
 * are targets; the persistence step turns a pattern into the
 * intensities the canvas draws.
 */
export type LitPattern = readonly boolean[];

/** Character cells across the matrix: 26 cells of 6 dots. */
export const TEXT_COLUMNS = 26;

/** Dots per character cell: the 5-dot glyph and one space. */
const CELL_PITCH = 6;

/** A pattern with no dot lit. */
export const blankPattern = (): LitPattern =>
  Array.from({ length: LCD_DOTS }, () => false);

/**
 * The pattern with the dot at (x, y) lit and every other dot
 * as it was. A position outside the matrix changes nothing.
 */
export const patternWithDot = (pattern: LitPattern, x: number, y: number): LitPattern => {
  if (x < 0 || x >= LCD_WIDTH || y < 0 || y >= LCD_HEIGHT) {
    return pattern;
  }
  const index = dotIndex(x, y);
  return pattern.map((lit, i) => lit || i === index);
};

/** The union of two patterns: a dot lit in either is lit. */
export const overlayPatterns = (base: LitPattern, over: LitPattern): LitPattern =>
  base.map((lit, i) => lit || over[i] === true);

/**
 * The pattern for a picture (SPEC 1.4): the seven row
 * masks, in which the bit of weight 2^c is the dot in
 * column c. Bits past the right edge do not exist; a
 * negative mask reads in its two's-complement form, as
 * the shift states it.
 */
export const picturePattern = (rows: readonly bigint[]): LitPattern =>
  Array.from({ length: LCD_DOTS }, (_, index) => {
    const mask = rows[Math.floor(index / LCD_WIDTH)] ?? 0n;
    return ((mask >> BigInt(index % LCD_WIDTH)) & 1n) === 1n;
  });

/**
 * The pattern for one line of text: glyphs from the font, one
 * character cell each, starting at the left edge. The text is
 * canonicalized to uppercase by the font lookup, and text
 * past the right edge is clipped, never wrapped - the matrix
 * is a single line.
 */
export const textPattern = (text: string): LitPattern => {
  const lit = new Set(
    Array.from(text)
      .slice(0, TEXT_COLUMNS)
      .flatMap((character, cell) =>
        glyphFor(character).flatMap((row, glyphY) =>
          Array.from(row).flatMap((mark, glyphX) =>
            mark === '#' ? [dotIndex(cell * CELL_PITCH + glyphX, glyphY)] : [],
          ),
        ),
      ),
  );
  return Array.from({ length: LCD_DOTS }, (_, index) => lit.has(index));
};
