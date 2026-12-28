/**
 * The device body as an SVG string: pure markup generation, no
 * DOM. ADR 0004 puts the body and keys in SVG (crisp at any
 * size, keys as real labelled elements) and the LCD on canvas;
 * this module generates the SVG half. The LCD is a window in
 * the body: the shell positions the canvas over LCD_WINDOW.
 */

/** Geometry of the LCD window inside the SVG viewBox. */
export const LCD_WINDOW = {
  x: 52,
  y: 61,
  width: 500,
  height: 22,
} as const;

/** The viewBox the whole device is drawn in. */
export const VIEW_BOX = { width: 760, height: 380 } as const;

type KeyTone = 'dark' | 'light';

type KeySpec = {
  readonly label: string;
  readonly units: number;
  readonly tone: KeyTone;
};

type KeyRow = readonly KeySpec[];

const key = (label: string, units = 1, tone: KeyTone = 'dark'): KeySpec => ({ label, units, tone });

const light = (label: string, units = 1): KeySpec => key(label, units, 'light');

/** The keyboard layout of the mock, top row first. */
export const KEY_ROWS: readonly KeyRow[] = [
  [light('ON'), light('DEF'), light('RUN'), light('RESERVE'), light('OFF')],
  [light('1'), light('2'), light('3'), light('4'), light('5'), light('6'), light('7'), light('8'), light('9'), light('0')],
  [key('Q'), key('W'), key('E'), key('R'), key('T'), key('Y'), key('U'), key('I'), key('O'), key('P')],
  [key('A'), key('S'), key('D'), key('F'), key('G'), key('H'), key('J'), key('K'), key('L')],
  [key('Z'), key('X'), key('C'), key('V'), key('B'), key('N'), key('M'), light('ENTER', 2)],
];

const KEY_UNIT = 64;
const KEY_HEIGHT = 34;
const KEY_GAP = 8;
const KEYS_LEFT = 40;
const KEYS_TOP = 126;
const ROW_PITCH = KEY_HEIGHT + 10;

const escapeText = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

const keySvg = (spec: KeySpec, x: number, y: number): string => {
  const width = spec.units * KEY_UNIT - KEY_GAP;
  const label = escapeText(spec.label);
  const className = spec.tone === 'light' ? 'key light' : 'key';
  return `<g class="${className}"><rect x="${String(x)}" y="${String(y)}" width="${String(width)}" height="${String(KEY_HEIGHT)}" rx="6"/><text x="${String(x + width / 2)}" y="${String(y + 22)}" text-anchor="middle">${label}</text></g>`;
};

const rowSvg = (row: KeyRow, y: number): string =>
  row
    .reduce<{ readonly x: number; readonly parts: readonly string[] }>(
      (acc, spec) => ({
        x: acc.x + spec.units * KEY_UNIT,
        parts: [...acc.parts, keySvg(spec, acc.x, y)],
      }),
      { x: KEYS_LEFT, parts: [] },
    )
    .parts.join('');

/** The full device mock as one SVG string. */
export const deviceSvg = (): string => {
  const rows = KEY_ROWS.map((row, index) => rowSvg(row, KEYS_TOP + index * ROW_PITCH)).join('');
  return `<svg viewBox="0 0 ${String(VIEW_BOX.width)} ${String(VIEW_BOX.height)}" role="img" aria-label="FLAT FC-1500 device mock" xmlns="http://www.w3.org/2000/svg"><rect class="body" x="10" y="10" width="740" height="360" rx="24"/><rect class="panel" x="10" y="10" width="740" height="106" rx="24"/><rect class="panel" x="10" y="68" width="740" height="48"/><text class="panel-note" x="40" y="32">HEAP SAFE GUARD / AUTO POWER OFF</text><text class="brand" x="584" y="72">FLAT</text><text class="model" x="584" y="94">FC-1500</text><text class="model-sub" x="584" y="108">FUNCTIONAL COMPUTER</text><rect class="bezel" x="40" y="48" width="524" height="48" rx="8"/><rect class="lcd-window" x="${String(LCD_WINDOW.x)}" y="${String(LCD_WINDOW.y)}" width="${String(LCD_WINDOW.width)}" height="${String(LCD_WINDOW.height)}"/>${rows}</svg>`;
};
