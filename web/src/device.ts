/**
 * The device body as an SVG string: pure markup generation, no
 * DOM. ADR 0004 puts the body and keys in SVG (crisp at any
 * size, keys as real labeled elements) and the LCD on canvas;
 * this module generates the SVG half. The LCD is a window in
 * the body: the shell positions the canvas over LCD_WINDOW.
 *
 * The keyboard is the export SHARP PC-1500's, transcribed key
 * by key (ADR 0010): 65 keys - the 64 matrix keys of the
 * service manual plus ON/BREAK outside the matrix. Every key
 * is a focusable button; the character and named keys also
 * answer to their physical counterparts (physicalKeys, keyed
 * by KeyboardEvent.key), and the rest are pointer and focus
 * keys. What a key does arrives with the modes (#22); this
 * module only says where the keys are and how they read.
 *
 * The surfaces are sampled from photographs of the reference
 * machine: a brushed silver body with a warm lower edge, a
 * bronze-brown metallic panel under a soft sheen, the milky
 * slide-in template over the function keys, and key caps drawn
 * as a shadow, a side wall and a gradient face, so the device
 * reads as an object rather than a diagram.
 */

/**
 * Geometry of the LCD glass inside the bezel: on the reference
 * machine the glass is larger than the dot area on every side,
 * the dot line sits in its lower part, and the annunciator
 * strip runs along the top inside the glass (SPEC 5.1).
 */
export const LCD_GLASS = {
  x: 112,
  y: 48,
  width: 724,
  height: 80,
} as const;

/** Geometry of the dot window (the canvas) inside the glass: its lower part, under the annunciator strip. */
export const LCD_WINDOW = {
  x: 124,
  y: 88,
  width: 700,
  height: 32,
} as const;

/** The identity of one annunciator segment in the strip. */
export type AnnunciatorId = 'busy' | 'shift' | 'run' | 'def' | 'reserve';

/** One annunciator: its segment identity, its printed word, and the center of its place in the strip. */
export type Annunciator = {
  readonly id: AnnunciatorId;
  readonly label: string;
  readonly x: number;
};

/**
 * The annunciator strip (SPEC 5.1): only what this machine has.
 * The reference machine also carries angle units, a lowercase
 * mark and RESERVE group numbers; FUNDAMENTAL has no
 * trigonometry, its source is uppercase-only, and RESERVE
 * assigns the six function keys directly, so none of those
 * segments exist here. BUSY and SHIFT sit at the left, the
 * three modes at the right, as on the reference.
 */
export const ANNUNCIATORS: readonly Annunciator[] = [
  { id: 'busy', label: 'BUSY', x: 152 },
  { id: 'shift', label: 'SHIFT', x: 224 },
  { id: 'run', label: 'RUN', x: 646 },
  { id: 'def', label: 'DEF', x: 706 },
  { id: 'reserve', label: 'RESERVE', x: 782 },
];

/** The viewBox the whole device is drawn in: the body's 195 by 86 millimeters at six units per millimeter. */
export const VIEW_BOX = { width: 1170, height: 516 } as const;

/** The printed tone of a key top on the reference machine. */
export type KeyTone = 'dark' | 'light' | 'orange' | 'red';

/** The identity of one of the 65 keys. */
export type KeyId =
  | 'off'
  | 'on'
  | 'def'
  | 'f1'
  | 'f2'
  | 'f3'
  | 'f4'
  | 'f5'
  | 'f6'
  | 'shift'
  | 'q'
  | 'w'
  | 'e'
  | 'r'
  | 't'
  | 'y'
  | 'u'
  | 'i'
  | 'o'
  | 'p'
  | '7'
  | '8'
  | '9'
  | 'slash'
  | 'cl'
  | 'a'
  | 's'
  | 'd'
  | 'f'
  | 'g'
  | 'h'
  | 'j'
  | 'k'
  | 'l'
  | '4'
  | '5'
  | '6'
  | 'star'
  | 'mode'
  | 'z'
  | 'x'
  | 'c'
  | 'v'
  | 'b'
  | 'n'
  | 'm'
  | 'lparen'
  | 'rparen'
  | '1'
  | '2'
  | '3'
  | 'minus'
  | 'left'
  | 'sml'
  | 'updown'
  | 'rcl'
  | 'space'
  | 'down'
  | 'up'
  | 'enter'
  | '0'
  | 'dot'
  | 'equals'
  | 'plus'
  | 'right';

/** One key of the layout: what it says, how it is printed, and which physical keys answer to it. */
export type KeySpec = {
  readonly id: KeyId;
  readonly label: string;
  readonly tone: KeyTone;
  /** The legend printed on the body above the key, where the reference prints one. */
  readonly legend?: string;
  /** KeyboardEvent.key values that press this key; absent for pointer and focus keys. */
  readonly physicalKeys?: readonly string[];
};

/** A key placed in the viewBox. */
export type PlacedKey = {
  readonly spec: KeySpec;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

const letter = (id: KeyId, label: string): KeySpec => ({
  id,
  label,
  tone: 'dark',
  physicalKeys: [label.toLowerCase()],
});

const digit = (id: KeyId, label: string): KeySpec => ({
  id,
  label,
  tone: 'light',
  physicalKeys: [label],
});

const symbol = (
  id: KeyId,
  label: string,
  tone: KeyTone,
  physicalKey: string,
  legend?: string,
): KeySpec =>
  legend === undefined
    ? { id, label, tone, physicalKeys: [physicalKey] }
    : { id, label, tone, physicalKeys: [physicalKey], legend };

const plain = (id: KeyId, label: string, tone: KeyTone, legend?: string): KeySpec =>
  legend === undefined ? { id, label, tone } : { id, label, tone, legend };

const functionKey = (id: KeyId, label: string, legend: string): KeySpec => ({
  id,
  label,
  tone: 'light',
  legend,
  physicalKeys: [label],
});

/** The function row, left to right, with its x positions: DEF, F1 to F6, SHIFT, OFF, ON. */
const FUNCTION_ROW: readonly { readonly spec: KeySpec; readonly x: number; readonly width: number }[] = [
  { spec: plain('def', 'DEF', 'dark'), x: 48, width: 62 },
  { spec: functionKey('f1', 'F1', '!'), x: 236, width: 60 },
  { spec: functionKey('f2', 'F2', '"'), x: 312, width: 60 },
  { spec: functionKey('f3', 'F3', '#'), x: 388, width: 60 },
  { spec: functionKey('f4', 'F4', '$'), x: 464, width: 60 },
  { spec: functionKey('f5', 'F5', '%'), x: 540, width: 60 },
  { spec: functionKey('f6', 'F6', '&'), x: 616, width: 60 },
  { spec: { id: 'shift', label: 'SHIFT', tone: 'orange', physicalKeys: ['Shift'] }, x: 760, width: 66 },
  { spec: plain('off', 'OFF', 'dark'), x: 984, width: 56 },
  { spec: plain('on', 'ON', 'dark', 'BREAK'), x: 1052, width: 56 },
];

const FUNCTION_Y = 200;
const FUNCTION_HEIGHT = 32;

/** One entry of a main-block row: a key, a key spanning some columns, a key at a measured absolute position, or the empty panel where the reference leaves a gap. */
type RowEntry =
  | KeySpec
  | { readonly spec: KeySpec; readonly units: number }
  | { readonly spec: KeySpec; readonly x: number; readonly width: number }
  | { readonly gap: number };

const entry = (spec: KeySpec, units = 1): RowEntry => ({ spec, units });

const gap = (units = 1): RowEntry => ({ gap: units });

/** The main block on its 15-column grid, top row first. Rows 2 and 3 leave column 10 empty, as the reference does. The letter area is staggered (ROW_STAGGER); the pad and the right-hand column are not. */
const MAIN_ROWS: readonly (readonly RowEntry[])[] = [
  [
    letter('q', 'Q'),
    letter('w', 'W'),
    letter('e', 'E'),
    letter('r', 'R'),
    letter('t', 'T'),
    letter('y', 'Y'),
    letter('u', 'U'),
    letter('i', 'I'),
    letter('o', 'O'),
    letter('p', 'P'),
    digit('7', '7'),
    digit('8', '8'),
    digit('9', '9'),
    symbol('slash', '/', 'light', '/', '?'),
    { ...plain('cl', 'CL', 'red', 'CA'), physicalKeys: ['Escape'] },
  ],
  [
    letter('a', 'A'),
    letter('s', 'S'),
    letter('d', 'D'),
    letter('f', 'F'),
    letter('g', 'G'),
    letter('h', 'H'),
    letter('j', 'J'),
    letter('k', 'K'),
    letter('l', 'L'),
    gap(),
    digit('4', '4'),
    digit('5', '5'),
    digit('6', '6'),
    symbol('star', '*', 'light', '*', ':'),
    plain('mode', 'MODE', 'dark'),
  ],
  [
    letter('z', 'Z'),
    letter('x', 'X'),
    letter('c', 'C'),
    letter('v', 'V'),
    letter('b', 'B'),
    letter('n', 'N'),
    letter('m', 'M'),
    symbol('lparen', '(', 'dark', '(', '<'),
    symbol('rparen', ')', 'dark', ')', '>'),
    gap(),
    digit('1', '1'),
    digit('2', '2'),
    digit('3', '3'),
    symbol('minus', '−', 'light', '-', ','),
    { ...plain('left', '◀', 'dark', 'DEL'), physicalKeys: ['ArrowLeft', 'Backspace', 'Delete'] },
  ],
  [
    plain('sml', 'SML', 'light'),
    plain('updown', '↕', 'light'),
    plain('rcl', 'RCL', 'light'),
    entry(symbol('space', 'SPACE', 'dark', ' ', '^'), 2),
    symbol('down', '↓', 'dark', 'ArrowDown', 'π'),
    symbol('up', '↑', 'dark', 'ArrowUp', '√'),
    // ENTER starts at column 8 with the row's stagger and is
    // about one and three-quarter columns wide, as measured;
    // it does not sit on the column grid.
    { spec: symbol('enter', 'ENTER', 'light', 'Enter'), x: 603, width: 126 },
    gap(3),
    digit('0', '0'),
    symbol('dot', '•', 'light', '.'),
    symbol('equals', '=', 'light', '=', '@'),
    symbol('plus', '+', 'light', '+', ';'),
    { ...plain('right', '▶', 'dark', 'INS'), physicalKeys: ['ArrowRight'] },
  ],
];

const GRID_LEFT = 48;
const COLUMN_PITCH = 72;
const KEY_GAP = 10;
const MAIN_TOP = 254;
const ROW_PITCH = 65;
const KEY_HEIGHT = 43;

/** The typewriter stagger of the letter area, per main row, measured from the owner's photograph of the reference machine (ADR 0010): row 2 sits a quarter pitch right of row 1, rows 3 and 4 seven tenths. Keys starting at column 10 or beyond - the pad and the right-hand column - are never staggered. */
const ROW_STAGGER: readonly number[] = [0, 17, 50, 50];

const placeFunctionRow = (): readonly PlacedKey[] =>
  FUNCTION_ROW.map(({ spec, x, width }) => ({
    spec,
    x,
    y: FUNCTION_Y,
    width,
    height: FUNCTION_HEIGHT,
  }));

const placeMainRows = (): readonly PlacedKey[] =>
  MAIN_ROWS.flatMap((row, rowIndex) => {
    const stagger = ROW_STAGGER[rowIndex] ?? 0;
    return row
      .reduce<{
        readonly column: number;
        readonly placed: readonly PlacedKey[];
      }>(
        (acc, rowEntry) => {
          if ('gap' in rowEntry) {
            return { column: acc.column + rowEntry.gap, placed: acc.placed };
          }
          const spec = 'spec' in rowEntry ? rowEntry.spec : rowEntry;
          const y = MAIN_TOP + rowIndex * ROW_PITCH;
          if ('x' in rowEntry) {
            const placed: PlacedKey = {
              spec,
              x: rowEntry.x,
              y,
              width: rowEntry.width,
              height: KEY_HEIGHT,
            };
            return { column: acc.column, placed: [...acc.placed, placed] };
          }
          const units = 'units' in rowEntry ? rowEntry.units : 1;
          const offset = acc.column < 10 ? stagger : 0;
          const placed: PlacedKey = {
            spec,
            x: GRID_LEFT + acc.column * COLUMN_PITCH + offset,
            y,
            width: units * COLUMN_PITCH - KEY_GAP,
            height: KEY_HEIGHT,
          };
          return { column: acc.column + units, placed: [...acc.placed, placed] };
        },
        { column: 0, placed: [] },
      )
      .placed;
  });

/** Every key of the device, placed: the function row, then the main block, top to bottom. */
export const KEY_PLACEMENTS: readonly PlacedKey[] = [...placeFunctionRow(), ...placeMainRows()];

/** Whether a string is one of the device's key ids. */
export const isKeyId = (id: string): id is KeyId =>
  KEY_PLACEMENTS.some((placed) => placed.spec.id === id);

/** The device key a physical key press answers to, or undefined when the physical key has no counterpart. */
export const keyForPhysicalKey = (physicalKey: string): KeyId | undefined => {
  const normalized = physicalKey.length === 1 ? physicalKey.toLowerCase() : physicalKey;
  return KEY_PLACEMENTS.find((placed) => placed.spec.physicalKeys?.includes(normalized) === true)?.spec.id;
};

const escapeText = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

const keySvg = (placed: PlacedKey): string => {
  const { spec, x, y, width, height } = placed;
  const centerX = x + width / 2;
  const legend =
    spec.legend === undefined
      ? ''
      : `<text class="legend" x="${String(centerX)}" y="${String(y - 6)}" text-anchor="middle">${escapeText(spec.legend)}</text>`;
  return `<g class="key ${spec.tone}" data-key="${spec.id}" tabindex="0" role="button" aria-label="${escapeText(spec.label)}">${legend}<rect class="key-shadow" x="${String(x)}" y="${String(y + 3)}" width="${String(width)}" height="${String(height)}" rx="6"/><rect class="key-side" x="${String(x)}" y="${String(y)}" width="${String(width)}" height="${String(height)}" rx="6"/><rect class="key-face" x="${String(x + 1.5)}" y="${String(y + 1)}" width="${String(width - 3)}" height="${String(height - 4)}" rx="5"/><text class="key-label" x="${String(centerX)}" y="${String(y + height / 2 + 5)}" text-anchor="middle">${escapeText(spec.label)}</text></g>`;
};

/** The shared surface definitions: metal and key-cap gradients, the panel sheen, and the grain that keeps the body from reading as flat color. */
const DEFS = `<defs><linearGradient id="body-grad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d9dbde"/><stop offset="0.55" stop-color="#c2c5c9"/><stop offset="0.92" stop-color="#acaeb2"/><stop offset="1" stop-color="#97876c"/></linearGradient><linearGradient id="panel-grad" gradientUnits="userSpaceOnUse" x1="0" y1="8" x2="0" y2="180"><stop offset="0" stop-color="#4d3a28"/><stop offset="0.5" stop-color="#33291f"/><stop offset="1" stop-color="#211a14"/></linearGradient><linearGradient id="sheen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity="0.14"/><stop offset="0.45" stop-color="#ffffff" stop-opacity="0.02"/><stop offset="0.6" stop-color="#ffffff" stop-opacity="0"/></linearGradient><linearGradient id="panel-shadow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#14100c" stop-opacity="0.28"/><stop offset="1" stop-color="#14100c" stop-opacity="0"/></linearGradient><linearGradient id="bezel-grad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d3d6d9"/><stop offset="1" stop-color="#a3a7aa"/></linearGradient><linearGradient id="brand-grad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6f1e5"/><stop offset="1" stop-color="#c9c0aa"/></linearGradient><linearGradient id="key-dark" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4c443c"/><stop offset="0.55" stop-color="#2a2521"/><stop offset="1" stop-color="#171310"/></linearGradient><linearGradient id="key-light" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4f1ec"/><stop offset="0.55" stop-color="#ddd9d2"/><stop offset="1" stop-color="#bab6ab"/></linearGradient><linearGradient id="key-orange" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f0a844"/><stop offset="0.55" stop-color="#d07c26"/><stop offset="1" stop-color="#a35a16"/></linearGradient><linearGradient id="key-red" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d24f42"/><stop offset="0.55" stop-color="#b3372c"/><stop offset="1" stop-color="#87271e"/></linearGradient><filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" stitchTiles="stitch"/><feColorMatrix type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.6 0"/></filter></defs>`;

/** One annunciator segment in the strip: its word, dark in the glass, lit or unlit by its class (the shell syncs the class). */
const annunciatorSvg = (annunciator: Annunciator): string =>
  `<text class="annunciator" data-annunciator="${annunciator.id}" x="${String(annunciator.x)}" y="71" text-anchor="middle">${escapeText(annunciator.label)}</text>`;

/** The full device as one SVG string. */
export const deviceSvg = (): string => {
  const keys = KEY_PLACEMENTS.map(keySvg).join('');
  const annunciators = ANNUNCIATORS.map(annunciatorSvg).join('');
  return `<svg viewBox="0 0 ${String(VIEW_BOX.width)} ${String(VIEW_BOX.height)}" role="img" aria-label="FLAT FC-1500" xmlns="http://www.w3.org/2000/svg">${DEFS}<rect class="body" x="8" y="8" width="1154" height="500" rx="28"/><rect class="grain" x="8" y="8" width="1154" height="500" rx="28" filter="url(#grain)" opacity="0.05"/><rect class="panel" x="8" y="8" width="1154" height="172" rx="28"/><rect class="panel" x="8" y="96" width="1154" height="84"/><rect class="sheen" x="8" y="8" width="1154" height="172" fill="url(#sheen)"/><rect class="panel-shadow" x="8" y="180" width="1154" height="9" fill="url(#panel-shadow)"/><text class="panel-note" x="40" y="30">HEAP SAFE GUARD / AUTO POWER OFF</text><text class="brand" x="884" y="84">FLAT</text><text class="model" x="884" y="112">FC-1500</text><text class="model-sub" x="884" y="134">FUNCTIONAL COMPUTER</text><rect class="bezel" x="96" y="38" width="756" height="100" rx="10"/><rect class="lcd-glass" x="${String(LCD_GLASS.x)}" y="${String(LCD_GLASS.y)}" width="${String(LCD_GLASS.width)}" height="${String(LCD_GLASS.height)}" rx="4"/><rect class="lcd-window" x="${String(LCD_WINDOW.x)}" y="${String(LCD_WINDOW.y)}" width="${String(LCD_WINDOW.width)}" height="${String(LCD_WINDOW.height)}"/>${annunciators}<rect class="template" x="210" y="182" width="472" height="62" rx="6"/><text class="legend" x="1012" y="194" text-anchor="middle">POWER</text>${keys}</svg>`;
};
