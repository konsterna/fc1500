import { describe, expect, it } from 'vitest';
import type { ConsoleRunFunction, InspectValueFunction } from '../src/core';
import {
  initialConsole,
  parseConsoleRun,
  runConsole,
  toggleConsoleValue,
  type ConsoleState,
} from '../src/console';

/** A consoleRun success text for a list result: the halted snapshot, the marker, and a program. */
const runText =
  'STATUS halted\nSTEPS 30\nCELLS 12\nVALUE (1 2)\nS (1 2)\nC STOP\n' +
  'PROGRAM\nLDC 1\nSTOP\n';

const pairTreeText =
  'NODE pair @11 (1 2)\nCHILD head int - - 1\nCHILD tail pair @10 X (2)\n';

const fakeRun: ConsoleRunFunction = (expression) => {
  if (expression === 'CONS(1, CONS(2, NIL))') {
    return { ok: true, text: runText };
  }
  if (expression === 'BROKEN') {
    return { ok: true, text: 'not a run' };
  }
  return { ok: false, text: 'ERROR: UNDEFINED NAME NOSUCH' };
};

const fakeInspectValue: InspectValueFunction = (source, query) =>
  source === 'LDC 1\nSTOP\n' && query === '30 S 0'
    ? { ok: true, text: pairTreeText }
    : { ok: false, text: 'ERROR: NO SUCH VALUE' };

describe('parseConsoleRun', () => {
  it('reads the display, the halt step count, and the program', () => {
    expect(parseConsoleRun(runText)).toEqual({
      display: '(1 2)',
      steps: 30,
      program: 'LDC 1\nSTOP\n',
    });
  });

  it('rejects texts that are not a halted run with a program', () => {
    expect(parseConsoleRun('')).toBeNull();
    expect(parseConsoleRun('STATUS halted\nSTEPS 1\nCELLS 0\nVALUE 3\n')).toBeNull();
    expect(
      parseConsoleRun('STATUS running\nSTEPS 1\nCELLS 0\nPROGRAM\nLDC 1\n'),
    ).toBeNull();
    expect(
      parseConsoleRun('STATUS halted\nSTEPS 1\nCELLS 0\nVALUE 3\nPROGRAM\n'),
    ).toBeNull();
  });
});

describe('runConsole', () => {
  it('appends a result entry for a successful run', () => {
    const state = runConsole(initialConsole, fakeRun, 'CONS(1, CONS(2, NIL))', 45296);
    expect(state.entries).toEqual([
      {
        expression: 'CONS(1, CONS(2, NIL))',
        result: { display: '(1 2)', steps: 30, program: 'LDC 1\nSTOP\n' },
        error: null,
        clock: 45296,
        expanded: [],
        valueNodes: {},
      },
    ]);
  });

  it('appends the error line for a rejected expression', () => {
    const state = runConsole(initialConsole, fakeRun, 'NOSUCH(1)', 45296);
    expect(state.entries.at(0)?.error).toBe('ERROR: UNDEFINED NAME NOSUCH');
    expect(state.entries.at(0)?.result).toBeNull();
  });

  it('shows a core fault for a success that does not parse', () => {
    const state = runConsole(initialConsole, fakeRun, 'BROKEN', 45296);
    expect(state.entries.at(0)?.error).toBe('ERROR: CORE FAULT');
  });

  it('appends nothing for an empty expression', () => {
    expect(runConsole(initialConsole, fakeRun, '   ', 45296)).toBe(initialConsole);
  });
});

describe('toggleConsoleValue', () => {
  const withEntry = (): ConsoleState =>
    runConsole(initialConsole, fakeRun, 'CONS(1, CONS(2, NIL))', 45296);

  it('expands the result against the entry’s own program and halt', () => {
    const opened = toggleConsoleValue(withEntry(), fakeInspectValue, 0, 'S 0');
    expect(opened.entries.at(0)?.expanded).toEqual(['S 0']);
    expect(opened.entries.at(0)?.valueNodes['S 0']?.display).toBe('(1 2)');
    const closed = toggleConsoleValue(opened, fakeInspectValue, 0, 'S 0');
    expect(closed.entries.at(0)?.expanded).toEqual([]);
    expect(closed.entries.at(0)?.valueNodes).toEqual({});
  });

  it('leaves an error entry and a missing entry untouched', () => {
    const withError = runConsole(initialConsole, fakeRun, 'NOSUCH(1)', 45296);
    expect(toggleConsoleValue(withError, fakeInspectValue, 0, 'S 0')).toBe(withError);
    const state = withEntry();
    expect(toggleConsoleValue(state, fakeInspectValue, 5, 'S 0')).toBe(state);
  });
});
