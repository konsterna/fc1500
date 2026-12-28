import { describe, expect, it } from 'vitest';

import { allDark, allLit, dotIndex, LCD_DOTS, LCD_HEIGHT, LCD_WIDTH, peakIntensity, stepIntensities } from '../src/lcd';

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
