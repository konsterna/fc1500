/**
 * The console (SPEC 5.7): a prompt and a scrollback. Each
 * entry evaluates a FUNDAMENTAL expression against the
 * device session's current dictionary through the bridge's
 * consoleRun, and keeps the run - the compiled program and
 * its halt step count - so a result value expands against
 * the very run that produced it, through inspectValue.
 */
import type { ConsoleRunFunction, InspectValueFunction } from './core';
import {
  parseSnapshot,
  parseValueTree,
  toggleInView,
  type ValueNode,
} from './inspector';

/** A successful console run, as its entry keeps it: the result's display form, the halt's step count, and the compiled program its expansions replay. */
export type ConsoleResult = {
  readonly display: string;
  readonly steps: number;
  readonly program: string;
};

/** One scrollback entry: the expression, and either its run or the error line the device itself would show. The clock reading the entry was evaluated under (SPEC 5.7) is kept with it, so its expansion replays the same run. */
export type ConsoleEntry = {
  readonly expression: string;
  readonly result: ConsoleResult | null;
  readonly error: string | null;
  readonly clock: number;
  readonly expanded: readonly string[];
  readonly valueNodes: Readonly<Record<string, ValueNode>>;
};

/** The console's state: the scrollback, oldest first. */
export type ConsoleState = {
  readonly entries: readonly ConsoleEntry[];
};

/** The console before anything is evaluated. */
export const initialConsole: ConsoleState = { entries: [] };

/**
 * Parse a consoleRun success text: the halted snapshot's
 * text, a PROGRAM line, and the program itself. Returns
 * null for anything that is not exactly that - no marker,
 * a snapshot that does not parse or did not halt, or an
 * empty program.
 */
export const parseConsoleRun = (text: string): ConsoleResult | null => {
  const marker = '\nPROGRAM\n';
  const at = text.indexOf(marker);
  if (at < 0) {
    return null;
  }
  const snapshot = parseSnapshot(text.slice(0, at + 1));
  const program = text.slice(at + marker.length);
  if (snapshot?.status !== 'halted' || program === '') {
    return null;
  }
  return { display: snapshot.value, steps: snapshot.steps, program };
};

/**
 * Evaluate one expression and append its entry. An empty
 * expression appends nothing. A bridge failure becomes
 * the entry's error line; a success that does not parse
 * is a core fault, as elsewhere in the panel.
 */
export const runConsole = (
  state: ConsoleState,
  run: ConsoleRunFunction,
  expression: string,
  clock: number,
): ConsoleState => {
  if (expression.trim() === '') {
    return state;
  }
  const result = run(expression);
  if (!result.ok) {
    return {
      entries: [
        ...state.entries,
        { expression, result: null, error: result.text, clock, expanded: [], valueNodes: {} },
      ],
    };
  }
  const parsed = parseConsoleRun(result.text);
  if (parsed === null) {
    return {
      entries: [
        ...state.entries,
        {
          expression,
          result: null,
          error: 'ERROR: CORE FAULT',
          clock,
          expanded: [],
          valueNodes: {},
        },
      ],
    };
  }
  return {
    entries: [
      ...state.entries,
      { expression, result: parsed, error: null, clock, expanded: [], valueNodes: {} },
    ],
  };
};

/**
 * Open or close a value's expansion in one entry (SPEC
 * 5.7): the tree comes from replaying the entry's own
 * program to its halt through inspectValue, with the
 * result at the head of the stack. An error entry, or an
 * index with no entry, is left as it is.
 */
export const toggleConsoleValue = (
  state: ConsoleState,
  inspectValue: InspectValueFunction,
  index: number,
  path: string,
): ConsoleState => {
  const entry = state.entries.at(index);
  if (entry === undefined || entry.result === null) {
    return state;
  }
  const result = entry.result;
  const view = toggleInView(
    entry,
    (candidate) => {
      const fetched = inspectValue(
        result.program,
        `${String(result.steps)} ${candidate}`,
      );
      return fetched.ok ? parseValueTree(fetched.text) : null;
    },
    path,
  );
  if (view.expanded === entry.expanded && view.valueNodes === entry.valueNodes) {
    return state;
  }
  return {
    entries: state.entries.map((candidate, at) =>
      at === index
        ? { ...candidate, expanded: view.expanded, valueNodes: view.valueNodes }
        : candidate,
    ),
  };
};
