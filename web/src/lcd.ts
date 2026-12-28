/**
 * The LCD as pure data: a 156 x 7 dot matrix and the persistence
 * mathematics that makes dots fade instead of switching off.
 *
 * Nothing here touches the DOM. The shell (main.ts) owns the
 * canvas; this module owns what a frame means, so the fade the
 * device promises is unit-testable without a browser.
 */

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
