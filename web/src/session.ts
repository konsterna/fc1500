/**
 * The device session: power, the three modes, the input line
 * and its editing, the entered definitions and the RESERVE
 * assignments - the whole of SPEC section 5 as a pure state
 * machine over key activations.
 *
 * Nothing here touches the DOM or the Haskell core directly:
 * the core arrives as the Core interface (the bridge of
 * core.ts in production, a double in tests), and every
 * function takes and returns the session as a value, so the
 * behavior the acceptance scenario drives in a browser is
 * unit-testable without one.
 */

import type { KeyId } from './device';

/** The three modes of SPEC 5.3, in MODE-key cycle order. */
export type Mode = 'run' | 'def' | 'reserve';

/** One bridge result from the core: display text either way; a successful evaluation may also carry the picture the run was shown (SPEC 1.4), as its seven row masks. */
export type CoreResult =
  | { readonly ok: true; readonly text: string; readonly picture?: readonly bigint[] }
  | { readonly ok: false; readonly text: string };

/** The device operations of SPEC 5.4 to 5.6, as the core offers them. */
export type Core = {
  readonly evaluate: (definitions: string, expression: string, budget: string) => CoreResult;
  readonly checkDefinition: (definition: string) => CoreResult;
  readonly checkName: (definitions: string, name: string) => CoreResult;
};

/** The whole session state. */
export type Session = {
  readonly power: boolean;
  readonly mode: Mode;
  readonly input: string;
  readonly cursor: number;
  readonly shift: boolean;
  readonly message: string | null;
  readonly picture: readonly bigint[] | null;
  readonly definitions: string;
  readonly reserve: readonly (string | null)[];
  readonly reserveTarget: number | null;
  readonly expansion: boolean;
};

/** The device as it starts: off, in RUN, with the prelude only. */
export const initialSession: Session = {
  power: false,
  mode: 'run',
  input: '',
  cursor: 0,
  shift: false,
  message: null,
  picture: null,
  definitions: '',
  reserve: [null, null, null, null, null, null],
  reserveTarget: null,
  expansion: false,
};

const FUNCTION_KEYS: readonly KeyId[] = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6'];

const functionKeyIndex = (key: KeyId): number | undefined => {
  const index = FUNCTION_KEYS.indexOf(key);
  return index === -1 ? undefined : index;
};

/** The symbol keys and their characters, unshifted and shifted. */
const SYMBOL_CHARS: Readonly<Partial<Record<KeyId, readonly [string, string]>>> = {
  lparen: ['(', '<'],
  rparen: [')', '>'],
  minus: ['-', ','],
  slash: ['/', '?'],
  star: ['*', ':'],
  plus: ['+', ';'],
  equals: ['=', '@'],
  dot: ['.', '.'],
  space: [' ', '^'],
};

/**
 * The character a key types, unshifted and with the SHIFT
 * latch: the shifted forms are the panel legends of ADR 0010
 * (SPEC 5.3). Letters and digits type themselves in the
 * machine's uppercase canonical form.
 */
const charForKey = (key: KeyId, shifted: boolean): string | undefined => {
  if (key.length === 1 && key >= 'a' && key <= 'z') {
    return key.toUpperCase();
  }
  if (key.length === 1 && key >= '0' && key <= '9') {
    return key;
  }
  const pair = SYMBOL_CHARS[key];
  return pair === undefined ? undefined : pair[shifted ? 1 : 0];
};

/** The session with text spliced into the input line at the cursor. */
const insertAt = (session: Session, text: string): Session => ({
  ...session,
  input: session.input.slice(0, session.cursor) + text + session.input.slice(session.cursor),
  cursor: session.cursor + text.length,
});

/** The session with the message dismissed, as a key press first does; a shown picture is part of the message's display and is dismissed with it (SPEC 5.3). */
const dismissed = (session: Session): Session => ({ ...session, message: null, picture: null });

/**
 * Types text into the input line, as the physical keyboard
 * does: a message showing is dismissed and the text starts a
 * fresh line (SPEC 5.3).
 */
export const insertText = (session: Session, text: string): Session => {
  if (!session.power || text === '') {
    return session;
  }
  const base = session.message === null ? session : { ...dismissed(session), input: '', cursor: 0 };
  return insertAt(base, text);
};

/** Moves the cursor within the input line, clamped at both ends. */
export const moveCursor = (session: Session, delta: number): Session => {
  if (!session.power) {
    return session;
  }
  if (session.message !== null) {
    return dismissed(session);
  }
  const cursor = Math.min(Math.max(session.cursor + delta, 0), session.input.length);
  return { ...session, cursor };
};

/** Deletes the character before the cursor (the physical Backspace). */
export const deleteBackward = (session: Session): Session => {
  if (!session.power) {
    return session;
  }
  if (session.message !== null) {
    return dismissed(session);
  }
  if (session.cursor === 0) {
    return session;
  }
  return {
    ...session,
    input: session.input.slice(0, session.cursor - 1) + session.input.slice(session.cursor),
    cursor: session.cursor - 1,
  };
};

/** Deletes the character at the cursor (the physical Delete). */
export const deleteForward = (session: Session): Session => {
  if (!session.power) {
    return session;
  }
  if (session.message !== null) {
    return dismissed(session);
  }
  if (session.cursor >= session.input.length) {
    return session;
  }
  return {
    ...session,
    input: session.input.slice(0, session.cursor) + session.input.slice(session.cursor + 1),
  };
};

/** The cell budgets of SPEC 1.2 and 5.8, as the bridge carries them: text, like every bridge value. */
export const BASE_BUDGET = '1300';
export const EXPANDED_BUDGET = '5200';

/** The cell budget the session's configuration runs under: the expansion module's when fitted (SPEC 5.8). */
export const budgetOf = (session: Session): string =>
  session.expansion ? EXPANDED_BUDGET : BASE_BUDGET;

/**
 * Fits or removes the heap expansion module (SPEC 5.8): a
 * shell operation, not a key. The session is otherwise
 * untouched - definitions, assignments and the input line
 * survive - and the display reports the change. Setting the
 * state the module already has changes nothing.
 */
export const setExpansion = (session: Session, fitted: boolean): Session => {
  if (session.expansion === fitted) {
    return session;
  }
  return {
    ...session,
    expansion: fitted,
    message: fitted ? 'MODULE FITTED: 5200 CELLS' : 'MODULE REMOVED: 1300 CELLS',
    picture: null,
  };
};

/** ENTER in RUN mode (SPEC 5.4): evaluate and show the outcome - the picture the run was shown, when it was shown one, in place of the value's text (SPEC 5.4). */
const enterInRun = (session: Session, core: Core): Session => {
  if (session.input.trim() === '') {
    return session;
  }
  const result = core.evaluate(session.definitions, session.input, budgetOf(session));
  return {
    ...session,
    message: result.text,
    picture: result.ok ? (result.picture ?? null) : null,
  };
};

/** ENTER in DEF mode (SPEC 5.5): enter the definition, or show why not. */
const enterInDef = (session: Session, core: Core): Session => {
  if (session.input.trim() === '') {
    return session;
  }
  const result = core.checkDefinition(session.input);
  if (!result.ok) {
    return { ...session, message: result.text };
  }
  const definitions =
    session.definitions === '' ? session.input : `${session.definitions}\n${session.input}`;
  return {
    ...session,
    definitions,
    input: '',
    cursor: 0,
    message: `${result.text} DEFINED`,
  };
};

/** ENTER in RESERVE mode (SPEC 5.6): assign, clear, or explain. */
const enterInReserve = (session: Session, core: Core): Session => {
  const target = session.reserveTarget;
  if (target === null) {
    return { ...session, message: 'SELECT F1-F6' };
  }
  const label = `F${String(target + 1)}`;
  const name = session.input.trim().toUpperCase();
  if (name === '') {
    return {
      ...session,
      reserve: session.reserve.map((assigned, index) => (index === target ? null : assigned)),
      input: '',
      cursor: 0,
      reserveTarget: null,
      message: `${label} CLEARED`,
    };
  }
  const result = core.checkName(session.definitions, name);
  if (!result.ok) {
    return { ...session, message: result.text };
  }
  return {
    ...session,
    reserve: session.reserve.map((assigned, index) => (index === target ? name : assigned)),
    input: '',
    cursor: 0,
    reserveTarget: null,
    message: `${label} = ${name}`,
  };
};

const enter = (session: Session, core: Core): Session => {
  switch (session.mode) {
    case 'run':
      return enterInRun(session, core);
    case 'def':
      return enterInDef(session, core);
    case 'reserve':
      return enterInReserve(session, core);
  }
};

/** A function key in each mode (SPEC 5.6). */
const pressFunctionKey = (session: Session, index: number): Session => {
  switch (session.mode) {
    case 'reserve': {
      const assigned = session.reserve[index] ?? '';
      return { ...session, reserveTarget: index, input: assigned, cursor: assigned.length };
    }
    case 'run': {
      const name = session.reserve[index];
      return name === null || name === undefined ? session : insertAt(session, name);
    }
    case 'def':
      return session;
  }
};

const NEXT_MODE: Readonly<Record<Mode, Mode>> = {
  run: 'def',
  def: 'reserve',
  reserve: 'run',
};

/**
 * One key activation with an explicit shift state: the heart
 * of the state machine. Power gates everything but ON; a
 * message showing is dismissed first, with ENTER and CL
 * returning to the line that produced it and character and
 * function keys starting a fresh one (SPEC 5.3); the SHIFT
 * latch is consumed by the key it modifies.
 */
const activate = (session: Session, key: KeyId, core: Core, shifted: boolean): Session => {
  if (key === 'on') {
    return session.power
      ? session
      : {
          ...session,
          power: true,
          mode: 'run',
          input: '',
          cursor: 0,
          shift: false,
          message: null,
          picture: null,
          reserveTarget: null,
        };
  }
  if (!session.power) {
    return session;
  }
  if (key === 'off') {
    return {
      ...session,
      power: false,
      mode: 'run',
      input: '',
      cursor: 0,
      shift: false,
      message: null,
      picture: null,
      reserveTarget: null,
    };
  }
  if (key === 'shift') {
    return { ...session, shift: !session.shift };
  }
  if (session.message !== null && (key === 'enter' || key === 'cl')) {
    return { ...dismissed(session), shift: false };
  }
  const fresh =
    session.message !== null && (charForKey(key, shifted) !== undefined || functionKeyIndex(key) !== undefined)
      ? { ...dismissed(session), input: '', cursor: 0 }
      : session.message !== null
        ? dismissed(session)
        : session;
  const base: Session = { ...fresh, shift: false };
  const character = charForKey(key, shifted);
  if (character !== undefined) {
    return insertAt(base, character);
  }
  const functionIndex = functionKeyIndex(key);
  if (functionIndex !== undefined) {
    return pressFunctionKey(base, functionIndex);
  }
  if (key === 'left') {
    return shifted
      ? deleteBackward(base)
      : { ...base, cursor: Math.max(base.cursor - 1, 0) };
  }
  if (key === 'right') {
    return shifted
      ? insertAt(base, ' ')
      : { ...base, cursor: Math.min(base.cursor + 1, base.input.length) };
  }
  if (key === 'cl') {
    return { ...base, input: '', cursor: 0 };
  }
  if (key === 'mode') {
    return { ...base, mode: NEXT_MODE[base.mode], reserveTarget: null };
  }
  if (key === 'def') {
    return { ...base, mode: 'def', reserveTarget: null };
  }
  if (key === 'enter') {
    return enter(base, core);
  }
  return base;
};

/**
 * A press of an on-screen key: the SHIFT latch of the session
 * is the shift state, and pressing SHIFT toggles it.
 */
export const pressKey = (session: Session, key: KeyId, core: Core): Session =>
  activate(session, key, core, session.shift);

/**
 * A named key from the physical keyboard (ENTER, CL via
 * Escape, a function key): the physical shift is already in
 * the characters it produced, so no latch applies.
 */
export const pressNamedKey = (session: Session, key: KeyId, core: Core): Session =>
  activate(session, key, core, false);

/**
 * A program file load landing in the session (SPEC 4.3): the
 * file's text - already validated by the core - replaces the
 * entered definitions wholesale, the RESERVE assignments are
 * cleared (they named the previous dictionary), the input
 * line is emptied, and the display reports the count.
 */
export const applyLoad = (session: Session, text: string, count: number): Session => ({
  ...session,
  definitions: text,
  reserve: [null, null, null, null, null, null],
  reserveTarget: null,
  input: '',
  cursor: 0,
  message: `LOADED ${String(count)} ${count === 1 ? 'DEFINITION' : 'DEFINITIONS'}`,
  picture: null,
});

/**
 * Shows a line produced outside the key machine - a rejected
 * program file's error (SPEC 4.3) - as the session's message,
 * leaving everything else as it stands.
 */
export const showMessage = (session: Session, text: string): Session => ({
  ...session,
  message: text,
  picture: null,
});

/** What the LCD line shows, and where in it the cursor sits. */
export type DisplayWindow = {
  readonly text: string;
  readonly cursor: number | null;
};

const DISPLAY_COLUMNS = 26;

const MODE_TAGS: Readonly<Record<Mode, string>> = {
  run: 'RUN READY',
  def: 'DEF READY',
  reserve: 'RESERVE: SELECT KEY',
};

/**
 * The visible window of the display (SPEC 5.1): dark when
 * off; a message from its first character; the readiness tag
 * on an empty line; otherwise the input line - with the
 * RESERVE prompt while a name is being typed - windowed so
 * the cursor stays visible, the cursor keeping its own cell
 * at the end of a line.
 */
export const displayWindow = (session: Session): DisplayWindow => {
  if (!session.power) {
    return { text: '', cursor: null };
  }
  if (session.message !== null) {
    return { text: session.message.slice(0, DISPLAY_COLUMNS), cursor: null };
  }
  const prefix =
    session.mode === 'reserve' && session.reserveTarget !== null
      ? `F${String(session.reserveTarget + 1)}=`
      : '';
  const line = prefix + session.input;
  if (line === '') {
    return { text: MODE_TAGS[session.mode], cursor: null };
  }
  const cursorPos = prefix.length + session.cursor;
  const effectiveLength = line.length + (cursorPos === line.length ? 1 : 0);
  if (effectiveLength <= DISPLAY_COLUMNS) {
    return { text: line, cursor: cursorPos };
  }
  const start = Math.min(Math.max(cursorPos - 20, 0), effectiveLength - DISPLAY_COLUMNS);
  return { text: line.slice(start, start + DISPLAY_COLUMNS), cursor: cursorPos - start };
};
