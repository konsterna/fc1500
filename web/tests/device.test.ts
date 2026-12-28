import { describe, expect, it } from 'vitest';

import { deviceSvg, KEY_ROWS, LCD_WINDOW, VIEW_BOX } from '../src/device';

describe('device mock geometry', () => {
  it('draws in a 760 by 380 viewBox', () => {
    expect(deviceSvg()).toContain(`viewBox="0 0 ${String(VIEW_BOX.width)} ${String(VIEW_BOX.height)}"`);
  });

  it('names the maker and the model on the body', () => {
    const svg = deviceSvg();
    expect(svg).toContain('>FLAT<');
    expect(svg).toContain('>FC-1500<');
  });

  it('places the LCD window inside the body', () => {
    expect(LCD_WINDOW.x).toBeGreaterThan(0);
    expect(LCD_WINDOW.y).toBeGreaterThan(0);
    expect(LCD_WINDOW.x + LCD_WINDOW.width).toBeLessThan(VIEW_BOX.width);
    expect(LCD_WINDOW.y + LCD_WINDOW.height).toBeLessThan(VIEW_BOX.height);
  });

  it('keeps the LCD window at the dot matrix aspect, roughly', () => {
    const aspect = LCD_WINDOW.width / LCD_WINDOW.height;
    expect(aspect).toBeGreaterThan(20);
    expect(aspect).toBeLessThan(24);
  });
});

describe('keyboard mock', () => {
  it('renders one SVG group per key in the layout', () => {
    const keyCount = KEY_ROWS.reduce((sum, row) => sum + row.length, 0);
    const rendered = deviceSvg().match(/class="key/g) ?? [];
    expect(rendered).toHaveLength(keyCount);
  });

  it('renders the mode and digit keys light, the letter keys dark', () => {
    const svg = deviceSvg();
    const light = svg.match(/class="key light"/g) ?? [];
    // 5 mode keys + 10 digit keys + ENTER.
    expect(light).toHaveLength(16);
    expect(svg).toContain('class="panel"');
  });

  it('has the mode keys of the device fiction', () => {
    const svg = deviceSvg();
    ['ON', 'DEF', 'RUN', 'RESERVE', 'OFF'].forEach((label) => {
      expect(svg).toContain(`>${label}<`);
    });
  });

  it('has a full QWERTY row and an ENTER key', () => {
    const svg = deviceSvg();
    ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'].forEach((label) => {
      expect(svg).toContain(`>${label}<`);
    });
    expect(svg).toContain('>ENTER<');
  });
});
