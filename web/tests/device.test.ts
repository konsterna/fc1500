import { describe, expect, it } from 'vitest';

import {
  ANNUNCIATORS,
  deviceSvg,
  isKeyId,
  KEY_PLACEMENTS,
  keyForPhysicalKey,
  LCD_GLASS,
  LCD_WINDOW,
  VIEW_BOX,
  type KeyId,
} from '../src/device';

const placement = (id: KeyId) => {
  const found = KEY_PLACEMENTS.find((placed) => placed.spec.id === id);
  if (found === undefined) {
    throw new Error(`no placement for ${id}`);
  }
  return found;
};

describe('device geometry', () => {
  it('draws in a 1170 by 516 viewBox, the body at six units per millimeter', () => {
    expect(VIEW_BOX).toEqual({ width: 1170, height: 516 });
    expect(deviceSvg()).toContain('viewBox="0 0 1170 516"');
  });

  it('names the maker and the model on the body', () => {
    const svg = deviceSvg();
    expect(svg).toContain('>FLAT<');
    expect(svg).toContain('>FC-1500<');
    expect(svg).toContain('>FUNCTIONAL COMPUTER<');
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

describe('LCD glass and annunciators (#71, SPEC 5.1)', () => {
  it('gives the glass margins around the dot window on every side', () => {
    expect(LCD_WINDOW.x).toBeGreaterThan(LCD_GLASS.x);
    expect(LCD_WINDOW.y).toBeGreaterThan(LCD_GLASS.y);
    expect(LCD_WINDOW.x + LCD_WINDOW.width).toBeLessThan(LCD_GLASS.x + LCD_GLASS.width);
    expect(LCD_WINDOW.y + LCD_WINDOW.height).toBeLessThan(LCD_GLASS.y + LCD_GLASS.height);
  });

  it('puts the dot window in the lower part of the glass, under the strip', () => {
    expect(LCD_WINDOW.y - LCD_GLASS.y).toBeGreaterThanOrEqual(30);
  });

  it('carries exactly the annunciators this machine has, in the reference order', () => {
    expect(ANNUNCIATORS.map((annunciator) => annunciator.id)).toEqual([
      'busy',
      'shift',
      'run',
      'def',
      'reserve',
    ]);
    expect(ANNUNCIATORS.map((annunciator) => annunciator.label)).toEqual([
      'BUSY',
      'SHIFT',
      'RUN',
      'DEF',
      'RESERVE',
    ]);
  });

  it('keeps the mode annunciators apart from BUSY and SHIFT, modes at the right', () => {
    const xs = new Map(ANNUNCIATORS.map((annunciator) => [annunciator.id, annunciator.x]));
    expect(xs.get('shift') ?? 0).toBeGreaterThan(xs.get('busy') ?? 0);
    expect(xs.get('run') ?? 0).toBeGreaterThan((xs.get('shift') ?? 0) + 200);
    expect(xs.get('def') ?? 0).toBeGreaterThan(xs.get('run') ?? 0);
    expect(xs.get('reserve') ?? 0).toBeGreaterThan(xs.get('def') ?? 0);
    expect(xs.get('reserve') ?? 0).toBeLessThan(LCD_GLASS.x + LCD_GLASS.width);
  });

  it('renders one annunciator element per entry, all unlit in the markup', () => {
    const svg = deviceSvg();
    ANNUNCIATORS.forEach((annunciator) => {
      expect(svg).toContain(`data-annunciator="${annunciator.id}"`);
      expect(svg).toContain(`>${annunciator.label}<`);
    });
    expect(svg).not.toContain('annunciator lit');
  });
});

describe('keyboard layout (ADR 0010)', () => {
  it('has exactly 65 keys, the 64 matrix keys plus ON', () => {
    expect(KEY_PLACEMENTS).toHaveLength(65);
    const rendered = deviceSvg().match(/<g class="key /g) ?? [];
    expect(rendered).toHaveLength(65);
  });

  it('gives every key a unique id', () => {
    const ids = KEY_PLACEMENTS.map((placed) => placed.spec.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('keeps every key inside the viewBox and free of overlaps', () => {
    KEY_PLACEMENTS.forEach((placed) => {
      expect(placed.x).toBeGreaterThanOrEqual(0);
      expect(placed.y).toBeGreaterThanOrEqual(0);
      expect(placed.x + placed.width).toBeLessThanOrEqual(VIEW_BOX.width);
      expect(placed.y + placed.height).toBeLessThanOrEqual(VIEW_BOX.height);
    });
    KEY_PLACEMENTS.forEach((a, i) => {
      KEY_PLACEMENTS.slice(i + 1).forEach((b) => {
        const overlap =
          a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
        expect(overlap, `${a.spec.id} overlaps ${b.spec.id}`).toBe(false);
      });
    });
  });

  it('runs the function row DEF, F1 to F6, SHIFT, OFF, ON, left to right', () => {
    const row = ['def', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'shift', 'off', 'on'] as const;
    row.forEach((id, index) => {
      const placed = placement(id);
      expect(placed.y).toBe(placement('def').y);
      if (index > 0) {
        expect(placed.x).toBeGreaterThan(placement(row[index - 1] ?? 'def').x);
      }
    });
  });

  it('puts the panel legends of the function keys above them', () => {
    expect(placement('f1').spec.legend).toBe('!');
    expect(placement('f2').spec.legend).toBe('"');
    expect(placement('f3').spec.legend).toBe('#');
    expect(placement('f4').spec.legend).toBe('$');
    expect(placement('f5').spec.legend).toBe('%');
    expect(placement('f6').spec.legend).toBe('&');
    expect(placement('on').spec.legend).toBe('BREAK');
    const svg = deviceSvg();
    expect(svg).toContain('>POWER<');
    expect(svg).toContain('>BREAK<');
  });

  it('leaves column 10 empty in rows 2 and 3, as the reference does', () => {
    // Row 2: the key after L is the pad's 4, two columns later,
    // less row 2's stagger.
    expect(placement('4').x - placement('l').x).toBe(127);
    expect(placement('1').x - placement('rparen').x).toBe(94);
  });

  it('staggers the letter rows like a typewriter, as measured from the reference', () => {
    expect(placement('a').x - placement('q').x).toBe(17);
    expect(placement('z').x - placement('q').x).toBe(50);
    expect(placement('sml').x - placement('q').x).toBe(50);
  });

  it('keeps the numeric pad and the right column in straight columns', () => {
    expect(placement('4').x).toBe(placement('7').x);
    expect(placement('1').x).toBe(placement('7').x);
    expect(placement('0').x).toBe(placement('7').x);
    expect(placement('mode').x).toBe(placement('cl').x);
    expect(placement('right').x).toBe(placement('cl').x);
  });

  it('gives SPACE two columns and ENTER its measured place in row 4', () => {
    expect(placement('space').width).toBe(134);
    expect(placement('down').x - placement('space').x).toBe(144);
    expect(placement('enter').x).toBe(603);
    expect(placement('enter').width).toBe(126);
  });

  it('splits the cursor keys between row 4 and the right column', () => {
    expect(placement('up').y).toBe(placement('space').y);
    expect(placement('down').y).toBe(placement('space').y);
    expect(placement('left').x).toBe(placement('cl').x);
    expect(placement('right').x).toBe(placement('cl').x);
    expect(placement('left').spec.legend).toBe('DEL');
    expect(placement('right').spec.legend).toBe('INS');
    expect(placement('up').spec.legend).toBe('√');
    expect(placement('down').spec.legend).toBe('π');
  });

  it('ends the numeric pad with 0, the point, = and +', () => {
    const row = ['0', 'dot', 'equals', 'plus'] as const;
    row.forEach((id, index) => {
      expect(placement(id).y).toBe(placement('enter').y);
      if (index > 0) {
        expect(placement(id).x).toBeGreaterThan(placement(row[index - 1] ?? '0').x);
      }
    });
    expect(placement('equals').spec.legend).toBe('@');
  });

  it('colors the keys as the SHARP does', () => {
    expect(placement('q').spec.tone).toBe('dark');
    expect(placement('7').spec.tone).toBe('light');
    expect(placement('enter').spec.tone).toBe('light');
    expect(placement('shift').spec.tone).toBe('orange');
    expect(placement('cl').spec.tone).toBe('red');
    const svg = deviceSvg();
    expect(svg).toContain('class="key orange"');
    expect(svg).toContain('class="key red"');
  });

  it('makes every key a focusable button carrying its id', () => {
    const svg = deviceSvg();
    KEY_PLACEMENTS.forEach((placed) => {
      expect(svg).toContain(`data-key="${placed.spec.id}"`);
    });
    expect(svg).toContain('tabindex="0"');
    expect(svg).toContain('role="button"');
  });

  it('gives every key a label element the shell can rewrite (the RESERVE tops of #22)', () => {
    expect(deviceSvg().match(/class="key-label"/g)).toHaveLength(65);
  });

  it('recognizes exactly the placed keys as key ids', () => {
    expect(isKeyId('q')).toBe(true);
    expect(isKeyId('enter')).toBe(true);
    expect(isKeyId('bogus')).toBe(false);
    expect(isKeyId('')).toBe(false);
  });
});

describe('physical keyboard mapping', () => {
  it('maps letters, digits and the symbol keys to themselves', () => {
    expect(keyForPhysicalKey('q')).toBe('q');
    expect(keyForPhysicalKey('Q')).toBe('q');
    expect(keyForPhysicalKey('7')).toBe('7');
    expect(keyForPhysicalKey('/')).toBe('slash');
    expect(keyForPhysicalKey('*')).toBe('star');
    expect(keyForPhysicalKey('-')).toBe('minus');
    expect(keyForPhysicalKey('+')).toBe('plus');
    expect(keyForPhysicalKey('=')).toBe('equals');
    expect(keyForPhysicalKey('.')).toBe('dot');
    expect(keyForPhysicalKey('(')).toBe('lparen');
    expect(keyForPhysicalKey(')')).toBe('rparen');
  });

  it('maps the named physical keys', () => {
    expect(keyForPhysicalKey(' ')).toBe('space');
    expect(keyForPhysicalKey('Enter')).toBe('enter');
    expect(keyForPhysicalKey('Escape')).toBe('cl');
    expect(keyForPhysicalKey('Shift')).toBe('shift');
    expect(keyForPhysicalKey('F1')).toBe('f1');
    expect(keyForPhysicalKey('F6')).toBe('f6');
    expect(keyForPhysicalKey('ArrowLeft')).toBe('left');
    expect(keyForPhysicalKey('ArrowRight')).toBe('right');
    expect(keyForPhysicalKey('ArrowUp')).toBe('up');
    expect(keyForPhysicalKey('ArrowDown')).toBe('down');
    expect(keyForPhysicalKey('Backspace')).toBe('left');
    expect(keyForPhysicalKey('Delete')).toBe('left');
  });

  it('leaves the pointer-only keys unmapped, and nothing else', () => {
    const unmapped = KEY_PLACEMENTS.filter(
      (placed) => placed.spec.physicalKeys === undefined,
    ).map((placed) => placed.spec.id);
    expect(new Set(unmapped)).toEqual(
      new Set<KeyId>(['off', 'on', 'def', 'mode', 'sml', 'rcl', 'updown']),
    );
    expect(keyForPhysicalKey('F7')).toBeUndefined();
    expect(keyForPhysicalKey('Tab')).toBeUndefined();
  });
});
