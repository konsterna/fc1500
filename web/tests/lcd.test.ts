import { describe, expect, it } from 'vitest';

import {
  allDark,
  allLit,
  blankPattern,
  dotIndex,
  LCD_DOTS,
  LCD_HEIGHT,
  LCD_WIDTH,
  overlayPatterns,
  patternWithDot,
  peakIntensity,
  stepIntensities,
  TEXT_COLUMNS,
  textPattern,
} from '../src/lcd';

describe('LCD geometry', () => {
  it('is 156 by 7 dots', () => {
    expect(LCD_WIDTH).toBe(156);
    expect(LCD_HEIGHT).toBe(7);
    expect(LCD_DOTS).toBe(1092);
  });

  it('indexes dots in row-major order', () => {
    expect(dotIndex(0, 0)).toBe(0);
    expect(dotIndex(155, 0)).toBe(155);
    expect(dotIndex(0, 1)).toBe(156);
    expect(dotIndex(155, 6)).toBe(1091);
  });
});

describe('test pattern states', () => {
  it('allLit lights every dot at full intensity', () => {
    const intensities = allLit();
    expect(intensities).toHaveLength(LCD_DOTS);
    expect(intensities.every((value) => value === 1)).toBe(true);
    expect(peakIntensity(intensities)).toBe(1);
  });

  it('allDark fades every dot to zero', () => {
    const intensities = allDark();
    expect(intensities.every((value) => value === 0)).toBe(true);
    expect(peakIntensity(intensities)).toBe(0);
  });
});

describe('persistence', () => {
  it('decays a lit dot toward dark by the retention each step', () => {
    const dark = Array.from({ length: LCD_DOTS }, () => false);
    const once = stepIntensities(allLit(), dark, 0.94);
    expect(once[0]).toBeCloseTo(0.94);
    const twice = stepIntensities(once, dark, 0.94);
    expect(twice[0]).toBeCloseTo(0.94 * 0.94);
  });

  it('rises a dark dot toward lit by the complementary fraction', () => {
    const lit = Array.from({ length: LCD_DOTS }, () => true);
    const next = stepIntensities(allDark(), lit, 0.94);
    expect(next[0]).toBeCloseTo(0.06);
  });

  it('holds a dot at its target', () => {
    const lit = Array.from({ length: LCD_DOTS }, () => true);
    expect(stepIntensities(allLit(), lit, 0.94)[0]).toBe(1);
    const dark = Array.from({ length: LCD_DOTS }, () => false);
    expect(stepIntensities(allDark(), dark, 0.94)[0]).toBe(0);
  });

  it('fades below visibility after enough steps', () => {
    const dark = Array.from({ length: LCD_DOTS }, () => false);
    const faded = Array.from({ length: 80 }).reduce<ReturnType<typeof allLit>>(
      (current) => stepIntensities(current, dark, 0.94),
      allLit(),
    );
    expect(peakIntensity(faded)).toBeLessThan(0.02);
  });
});

describe('lit patterns', () => {
  it('fits 26 character cells across the matrix', () => {
    expect(TEXT_COLUMNS).toBe(26);
    expect(TEXT_COLUMNS * 6).toBe(LCD_WIDTH);
  });

  it('starts from a blank pattern with no dot lit', () => {
    const pattern = blankPattern();
    expect(pattern).toHaveLength(LCD_DOTS);
    expect(pattern.every((lit) => !lit)).toBe(true);
  });

  it('sets exactly one dot with patternWithDot', () => {
    const pattern = patternWithDot(blankPattern(), 3, 2);
    expect(pattern.filter((lit) => lit)).toHaveLength(1);
    expect(pattern[dotIndex(3, 2)]).toBe(true);
  });

  it('ignores dots outside the matrix', () => {
    const blank = blankPattern();
    expect(patternWithDot(blank, -1, 0)).toEqual(blank);
    expect(patternWithDot(blank, LCD_WIDTH, 0)).toEqual(blank);
    expect(patternWithDot(blank, 0, -1)).toEqual(blank);
    expect(patternWithDot(blank, 0, LCD_HEIGHT)).toEqual(blank);
  });

  it('overlays two patterns as the union of their dots', () => {
    const first = patternWithDot(blankPattern(), 0, 0);
    const second = patternWithDot(blankPattern(), 1, 0);
    const combined = overlayPatterns(first, second);
    expect(combined.filter((lit) => lit)).toHaveLength(2);
    expect(combined[dotIndex(0, 0)]).toBe(true);
    expect(combined[dotIndex(1, 0)]).toBe(true);
  });
});

describe('text patterns', () => {
  it('renders empty text as a blank pattern', () => {
    expect(textPattern('')).toEqual(blankPattern());
  });

  it('places the first glyph at the left edge with its own shape', () => {
    const pattern = textPattern('A');
    // The A glyph opens with .###. on its top row and ##### on
    // its crossbar row.
    expect(pattern[dotIndex(0, 0)]).toBe(false);
    expect(pattern[dotIndex(1, 0)]).toBe(true);
    expect(pattern[dotIndex(2, 0)]).toBe(true);
    expect(pattern[dotIndex(3, 0)]).toBe(true);
    expect(pattern[dotIndex(4, 0)]).toBe(false);
    expect(pattern[dotIndex(0, 3)]).toBe(true);
    expect(pattern[dotIndex(4, 3)]).toBe(true);
    // The spacing column after the glyph stays dark.
    expect(pattern[dotIndex(5, 0)]).toBe(false);
    expect(pattern[dotIndex(5, 3)]).toBe(false);
  });

  it('advances each character by one cell of six dots', () => {
    const pattern = textPattern('AA');
    expect(pattern[dotIndex(6 + 1, 0)]).toBe(true);
    expect(pattern[dotIndex(6 + 0, 0)]).toBe(false);
  });

  it('canonicalizes lowercase text to uppercase', () => {
    expect(textPattern('flat')).toEqual(textPattern('FLAT'));
  });

  it('clips text at the right edge instead of wrapping', () => {
    const text = 'ABCDEFGHIJKLMNOPQRSTUVWXYZABCD';
    const pattern = textPattern(text);
    expect(pattern).toHaveLength(LCD_DOTS);
    expect(pattern).toEqual(textPattern('ABCDEFGHIJKLMNOPQRSTUVWXYZ'));
  });
});
