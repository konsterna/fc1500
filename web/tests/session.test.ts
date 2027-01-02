import { describe, expect, it } from 'vitest';

import type { KeyId } from '../src/device';
import {
  applyLoad,
  budgetOf,
  deleteBackward,
  deleteForward,
  displayWindow,
  initialSession,
  insertText,
  moveCursor,
  pressKey,
  pressNamedKey,
  setExpansion,
  showMessage,
  type Core,
  type Session,
} from '../src/session';

/** A core double with the real one's contract: the display texts of SPEC 5 for the cases the suite drives. */
const fakeCore: Core = {
  evaluate: (definitions, expression, budget) => {
    if (expression === 'CELLS') {
      return { ok: true, text: budget };
    }
    if (expression === '1+2') {
      return { ok: true, text: '3' };
    }
    if (expression === 'SHOW(DOT(3, 2))') {
      return { ok: true, text: '(0 0 8 0 0 0 0)', picture: [0n, 0n, 8n, 0n, 0n, 0n, 0n] };
    }
    if (expression === 'FACT(5)' && definitions.includes('FACT')) {
      return { ok: true, text: '120' };
    }
    return { ok: false, text: `ERROR: UNDEFINED NAME ${expression}` };
  },
  checkDefinition: (definition) => {
    if (definition.startsWith('DEF FACT')) {
      return { ok: true, text: 'FACT' };
    }
    if (definition.startsWith('LET X')) {
      return { ok: true, text: 'X' };
    }
    return { ok: false, text: 'ERROR: NO DEFINITION' };
  },
  checkName: (definitions, name) => {
    if (name === 'LENGTH' || (name === 'FACT' && definitions.includes('FACT'))) {
      return { ok: true, text: '' };
    }
    return { ok: false, text: `ERROR: UNDEFINED NAME ${name}` };
  },
};

const on = (): Session => pressKey(initialSession, 'on', fakeCore);

const type = (session: Session, keys: readonly KeyId[]): Session =>
  keys.reduce((current, key) => pressKey(current, key, fakeCore), session);

/** A session in DEF mode with FACT entered, back in RUN mode. */
const withFact = (): Session => {
  const defined = pressKey(
    insertText(pressKey(on(), 'def', fakeCore), 'DEF FACT(N) = IF N = 0 THEN 1 ELSE N * FACT(N - 1)'),
    'enter',
    fakeCore,
  );
  return pressKey(pressKey(defined, 'mode', fakeCore), 'mode', fakeCore);
};

describe('power', () => {
  it('starts off, with a dark display, and only ON acts', () => {
    expect(initialSession.power).toBe(false);
    expect(displayWindow(initialSession)).toEqual({ text: '', cursor: null });
    expect(pressKey(initialSession, 'q', fakeCore)).toEqual(initialSession);
    expect(pressKey(initialSession, 'enter', fakeCore)).toEqual(initialSession);
  });

  it('powers on into RUN mode with the readiness text', () => {
    const session = on();
    expect(session.power).toBe(true);
    expect(session.mode).toBe('run');
    expect(displayWindow(session)).toEqual({ text: 'RUN READY', cursor: null });
  });

  it('powers off to a dark display and back on into RUN', () => {
    const off = pressKey(type(on(), ['q']), 'off', fakeCore);
    expect(off.power).toBe(false);
    expect(off.input).toBe('');
    expect(displayWindow(off).text).toBe('');
    expect(pressKey(off, 'on', fakeCore).mode).toBe('run');
  });

  it('retains definitions across power-off (HEAP SAFE GUARD)', () => {
    const off = pressKey(withFact(), 'off', fakeCore);
    expect(off.definitions).toContain('FACT');
    expect(pressKey(off, 'on', fakeCore).definitions).toContain('FACT');
  });
});

describe('typing and editing', () => {
  it('inserts the characters of the letter and digit keys, uppercase', () => {
    const session = type(on(), ['f', 'a', 'c', 't', 'lparen', '5', 'rparen']);
    expect(session.input).toBe('FACT(5)');
    expect(session.cursor).toBe(7);
  });

  it('latches SHIFT for one key, giving the panel legends', () => {
    const session = type(on(), ['shift', 'lparen', 'shift', 'minus']);
    expect(session.input).toBe('<,');
    expect(session.shift).toBe(false);
  });

  it('moves the cursor with the left and right keys and inserts there', () => {
    const moved = type(on(), ['a', 'b', 'left']);
    expect(moved.cursor).toBe(1);
    const inserted = pressKey(moved, 'x', fakeCore);
    expect(inserted.input).toBe('AXB');
    expect(pressKey(inserted, 'right', fakeCore).cursor).toBe(3);
  });

  it('deletes before the cursor with SHIFT and the left key (DEL)', () => {
    const session = type(on(), ['a', 'b', 'shift', 'left']);
    expect(session.input).toBe('A');
    expect(session.cursor).toBe(1);
  });

  it('inserts a space with SHIFT and the right key (INS)', () => {
    const session = type(on(), ['a', 'left', 'shift', 'right']);
    expect(session.input).toBe(' A');
    expect(session.cursor).toBe(1);
  });

  it('clears the line with CL', () => {
    const session = type(on(), ['a', 'b', 'cl']);
    expect(session.input).toBe('');
    expect(session.cursor).toBe(0);
  });

  it('inserts physical text as given and edits it with the primitives', () => {
    const typed = insertText(on(), 'Fact(5)');
    expect(typed.input).toBe('Fact(5)');
    const deleted = deleteBackward(moveCursor(typed, -2));
    expect(deleted.input).toBe('Fact5)');
    expect(deleteForward(deleted).input).toBe('Fact)');
  });
});

describe('RUN mode', () => {
  it('evaluates the line and shows the result as a message', () => {
    const session = pressKey(insertText(on(), '1+2'), 'enter', fakeCore);
    expect(session.message).toBe('3');
    expect(displayWindow(session)).toEqual({ text: '3', cursor: null });
  });

  it('starts a fresh line when a character key dismisses a message', () => {
    const shown = pressKey(insertText(on(), '1+2'), 'enter', fakeCore);
    const next = pressKey(shown, 'q', fakeCore);
    expect(next.message).toBe(null);
    expect(next.input).toBe('Q');
  });

  it('returns to the producing line when ENTER dismisses a message', () => {
    const shown = pressKey(insertText(on(), '1+2'), 'enter', fakeCore);
    const back = pressKey(shown, 'enter', fakeCore);
    expect(back.message).toBe(null);
    expect(back.input).toBe('1+2');
  });

  it('does nothing on ENTER with an empty line', () => {
    expect(pressKey(on(), 'enter', fakeCore).message).toBe(null);
  });

  it('holds the picture a run was shown, and dismisses it with the message', () => {
    const shown = pressKey(insertText(on(), 'SHOW(DOT(3, 2))'), 'enter', fakeCore);
    expect(shown.picture).toEqual([0n, 0n, 8n, 0n, 0n, 0n, 0n]);
    const next = pressKey(shown, 'q', fakeCore);
    expect(next.picture).toBe(null);
    expect(next.input).toBe('Q');
  });

  it('holds no picture for an ordinary result', () => {
    const session = pressKey(insertText(on(), '1+2'), 'enter', fakeCore);
    expect(session.picture).toBe(null);
  });
});

describe('DEF mode', () => {
  it('is selected by the DEF key and by MODE cycling', () => {
    expect(pressKey(on(), 'def', fakeCore).mode).toBe('def');
    expect(displayWindow(pressKey(on(), 'def', fakeCore)).text).toBe('DEF READY');
    expect(pressKey(on(), 'mode', fakeCore).mode).toBe('def');
    expect(pressKey(pressKey(on(), 'mode', fakeCore), 'mode', fakeCore).mode).toBe('reserve');
    expect(
      pressKey(pressKey(pressKey(on(), 'mode', fakeCore), 'mode', fakeCore), 'mode', fakeCore).mode,
    ).toBe('run');
  });

  it('enters a definition and confirms with its name', () => {
    const session = pressKey(
      insertText(pressKey(on(), 'def', fakeCore), 'DEF FACT(N) = N'),
      'enter',
      fakeCore,
    );
    expect(session.message).toBe('FACT DEFINED');
    expect(session.definitions).toBe('DEF FACT(N) = N');
    expect(session.input).toBe('');
  });

  it('shows the entry error and enters nothing for a bad line', () => {
    const session = pressKey(
      insertText(pressKey(on(), 'def', fakeCore), 'junk'),
      'enter',
      fakeCore,
    );
    expect(session.message).toBe('ERROR: NO DEFINITION');
    expect(session.definitions).toBe('');
  });
});

describe('RESERVE mode', () => {
  const inReserve = (): Session =>
    pressKey(pressKey(withFact(), 'mode', fakeCore), 'mode', fakeCore);

  it('asks for a function key first', () => {
    expect(displayWindow(inReserve()).text).toBe('RESERVE: SELECT KEY');
    expect(pressKey(inReserve(), 'enter', fakeCore).message).toBe('SELECT F1-F6');
  });

  it('prompts with the selected key and assigns a defined name', () => {
    const selected = pressKey(inReserve(), 'f1', fakeCore);
    expect(selected.reserveTarget).toBe(0);
    expect(displayWindow(selected).text).toBe('F1=');
    const assigned = pressKey(insertText(selected, 'FACT'), 'enter', fakeCore);
    expect(assigned.message).toBe('F1 = FACT');
    expect(assigned.reserve[0]).toBe('FACT');
    expect(assigned.reserveTarget).toBe(null);
  });

  it('rejects an undefined name and changes nothing', () => {
    const selected = pressKey(inReserve(), 'f2', fakeCore);
    const rejected = pressKey(insertText(selected, 'NOPE'), 'enter', fakeCore);
    expect(rejected.message).toBe('ERROR: UNDEFINED NAME NOPE');
    expect(rejected.reserve[1]).toBe(null);
  });

  it('clears an assignment with an empty name', () => {
    const assigned = pressKey(
      insertText(pressKey(inReserve(), 'f1', fakeCore), 'FACT'),
      'enter',
      fakeCore,
    );
    // Re-selecting the key recalls its assignment into the line.
    const reselected = pressKey(assigned, 'f1', fakeCore);
    expect(reselected.reserveTarget).toBe(0);
    expect(reselected.input).toBe('FACT');
    const emptied = pressKey(pressKey(reselected, 'cl', fakeCore), 'enter', fakeCore);
    expect(emptied.reserve[0]).toBe(null);
    expect(emptied.message).toBe('F1 CLEARED');
  });

  it('types the assigned name from the function key in RUN mode', () => {
    const assigned = pressKey(
      insertText(pressKey(inReserve(), 'f1', fakeCore), 'FACT'),
      'enter',
      fakeCore,
    );
    const run = pressKey(assigned, 'mode', fakeCore);
    expect(run.mode).toBe('run');
    const typed = pressKey(run, 'f1', fakeCore);
    expect(typed.input).toBe('FACT');
    const evaluated = pressKey(insertText(typed, '(5)'), 'enter', fakeCore);
    expect(evaluated.message).toBe('120');
  });

  it('leaves an unassigned function key inert in RUN mode', () => {
    expect(pressKey(on(), 'f3', fakeCore).input).toBe('');
  });
});

describe('the display window', () => {
  it('windows a long input line so the cursor stays visible', () => {
    const session = insertText(on(), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789');
    const window = displayWindow(session);
    expect(window.text).toBe('LMNOPQRSTUVWXYZ0123456789');
    expect(window.cursor).toBe(25);
  });

  it('shows a message from its first character, clipped at the edge', () => {
    const session = pressKey(insertText(on(), 'FACT(5)'), 'enter', fakeCore);
    expect(session.message).toBe('ERROR: UNDEFINED NAME FACT(5)');
    expect(displayWindow(session).text).toBe('ERROR: UNDEFINED NAME FACT');
  });

  it('places the cursor inside a short line', () => {
    const session = type(on(), ['a', 'b', 'left']);
    expect(displayWindow(session)).toEqual({ text: 'AB', cursor: 1 });
  });
});

describe('named physical keys', () => {
  it('runs the same ENTER as the on-screen key, without the latch', () => {
    const session = pressNamedKey(insertText(on(), '1+2'), 'enter', fakeCore);
    expect(session.message).toBe('3');
  });
});

describe('inert and gated keys', () => {
  it('ignores ON while already on, and the unassigned device keys', () => {
    const session = on();
    expect(pressKey(session, 'on', fakeCore)).toEqual(session);
    expect(pressKey(session, 'up', fakeCore)).toEqual(session);
    expect(pressKey(session, 'down', fakeCore)).toEqual(session);
    expect(pressKey(session, 'sml', fakeCore)).toEqual(session);
    expect(pressKey(session, 'rcl', fakeCore)).toEqual(session);
    expect(pressKey(session, 'updown', fakeCore)).toEqual(session);
  });

  it('leaves the function keys inert in DEF mode', () => {
    const session = pressKey(on(), 'def', fakeCore);
    expect(pressKey(session, 'f1', fakeCore)).toEqual(session);
  });

  it('gates the editing primitives on power', () => {
    expect(insertText(initialSession, 'A')).toEqual(initialSession);
    expect(moveCursor(initialSession, 1)).toEqual(initialSession);
    expect(deleteBackward(initialSession)).toEqual(initialSession);
    expect(deleteForward(initialSession)).toEqual(initialSession);
    expect(insertText(on(), '')).toEqual(on());
  });

  it('dismisses a message with the cursor and delete primitives, keeping the line', () => {
    const shown = pressKey(insertText(on(), '1+2'), 'enter', fakeCore);
    expect(moveCursor(shown, -1).message).toBe(null);
    expect(moveCursor(shown, -1).input).toBe('1+2');
    expect(deleteBackward(shown).message).toBe(null);
    expect(deleteForward(shown).message).toBe(null);
  });

  it('clamps the cursor at both ends of the line', () => {
    const session = insertText(on(), 'AB');
    expect(moveCursor(session, -99).cursor).toBe(0);
    expect(moveCursor(session, 99).cursor).toBe(2);
    expect(deleteForward(moveCursor(session, -2)).input).toBe('B');
  });

  it('deletes nothing at the line boundaries', () => {
    const session = insertText(on(), 'AB');
    expect(deleteBackward(moveCursor(session, -2))).toEqual(moveCursor(session, -2));
    expect(deleteForward(session)).toEqual(session);
  });

  it('does nothing on ENTER with an empty line in DEF mode', () => {
    const session = pressKey(on(), 'def', fakeCore);
    expect(pressKey(session, 'enter', fakeCore)).toEqual(session);
  });
});

describe('program file load (SPEC 4.3)', () => {
  it('replaces the definitions, clears RESERVE and reports the count', () => {
    const before = withFact();
    const loaded = applyLoad(before, 'DEF GCD(A, B) = A', 1);
    expect(loaded.definitions).toBe('DEF GCD(A, B) = A');
    expect(loaded.reserve).toEqual([null, null, null, null, null, null]);
    expect(loaded.reserveTarget).toBe(null);
    expect(loaded.input).toBe('');
    expect(loaded.message).toBe('LOADED 1 DEFINITION');
  });

  it('uses the plural for counts other than one', () => {
    expect(applyLoad(on(), 'DEF F(X) = X\nLET Y = 3', 2).message).toBe('LOADED 2 DEFINITIONS');
    expect(applyLoad(on(), '', 0).message).toBe('LOADED 0 DEFINITIONS');
  });

  it('keeps the power and mode of the session it lands in', () => {
    const loaded = applyLoad(pressKey(on(), 'def', fakeCore), 'LET Y = 3', 1);
    expect(loaded.power).toBe(true);
    expect(loaded.mode).toBe('def');
  });

  it('shows an external message without touching the rest', () => {
    const before = withFact();
    const shown = showMessage(before, 'ERROR: BUILT-IN NAME CONS');
    expect(shown.message).toBe('ERROR: BUILT-IN NAME CONS');
    expect(shown.definitions).toBe(before.definitions);
  });
});

describe('the heap expansion module (SPEC 5.8)', () => {
  it('runs evaluations under the built-in budget by default', () => {
    expect(budgetOf(initialSession)).toBe('1300');
    const session = pressKey(insertText(on(), 'CELLS'), 'enter', fakeCore);
    expect(session.message).toBe('1300');
  });

  it('fitting the module reports the expanded budget and evaluations use it', () => {
    const fitted = setExpansion(on(), true);
    expect(fitted.expansion).toBe(true);
    expect(fitted.message).toBe('MODULE FITTED: 5200 CELLS');
    expect(budgetOf(fitted)).toBe('5200');
    const session = pressKey(insertText(fitted, 'CELLS'), 'enter', fakeCore);
    expect(session.message).toBe('5200');
  });

  it('removing the module reports the built-in budget', () => {
    const removed = setExpansion(setExpansion(on(), true), false);
    expect(removed.expansion).toBe(false);
    expect(removed.message).toBe('MODULE REMOVED: 1300 CELLS');
    expect(budgetOf(removed)).toBe('1300');
  });

  it('setting the state the module already has changes nothing', () => {
    const session = on();
    expect(setExpansion(session, false)).toEqual(session);
    const fitted = setExpansion(session, true);
    expect(setExpansion(fitted, true)).toEqual(fitted);
  });

  it('survives power cycles and keeps the definitions', () => {
    const fitted = setExpansion(withFact(), true);
    const cycled = pressKey(pressKey(fitted, 'off', fakeCore), 'on', fakeCore);
    expect(cycled.expansion).toBe(true);
    expect(cycled.definitions).toContain('FACT');
  });
});
