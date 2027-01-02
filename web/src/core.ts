/**
 * The bridge to the Haskell core: the synchronous functions
 * the shell's Haskell half registers on globalThis.fc1500
 * (see shell/app/Main.hs), adapted to the Core interface of
 * session.ts, the InspectFunction of inspector.ts and the
 * CheckProgramFunction of programfile.ts.
 *
 * The core's answers are validated, never trusted: a result
 * that is not exactly { ok: boolean, text: string } becomes a
 * core fault line, and a missing bridge (the page served
 * without the compiled core) becomes a not-loaded line, so
 * the session state machine always has a Core to call.
 */

import type { Core, CoreResult } from './session';
import { playSounds, type SoundEvent } from './sound';

type BridgeFunction = (first: string, second: string, third: string) => unknown;

const isCoreResult = (value: unknown): value is CoreResult =>
  typeof value === 'object' &&
  value !== null &&
  'ok' in value &&
  'text' in value &&
  typeof value.ok === 'boolean' &&
  typeof value.text === 'string';

const call = (
  fn: BridgeFunction | undefined,
  first: string,
  second: string,
  third: string,
): CoreResult => {
  if (fn === undefined) {
    return { ok: false, text: 'ERROR: CORE NOT LOADED' };
  }
  const result = fn(first, second, third);
  return isCoreResult(result) ? result : { ok: false, text: 'ERROR: CORE FAULT' };
};

/**
 * The live clock reading (SPEC 1.4): the seconds since
 * midnight on the visitor's clock, taken at the moment of
 * the call. An evaluation takes its reading when it begins.
 */
export const liveClockSeconds = (): number => {
  const now = new Date();
  return now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
};

/**
 * The configuration text the bridge takes as a budgeted
 * call's last argument (ADR 0018): the cell budget, a
 * space, and the run's clock reading.
 */
export const configText = (budget: string, clock: number): string =>
  `${budget} ${String(clock)}`;

/**
 * Split an evaluation's bridge text into its display line
 * and its recorded sounds (ADR 0019): the bridge appends a
 * SOUNDS line of pitch:length pairs when the run recorded
 * any. A line that does not parse is no sounds at all.
 */
const splitSounds = (
  text: string,
): { readonly display: string; readonly sounds: readonly SoundEvent[] } => {
  const marker = '\nSOUNDS ';
  const at = text.indexOf(marker);
  if (at < 0) {
    return { display: text, sounds: [] };
  }
  const sounds = text
    .slice(at + marker.length)
    .split(' ')
    .flatMap((pair) => {
      const parts = pair.split(':');
      const pitch = Number(parts[0]);
      const length = Number(parts[1]);
      return parts.length === 2 && Number.isFinite(pitch) && Number.isFinite(length)
        ? [{ pitch, length }]
        : [];
    });
  return { display: text.slice(0, at), sounds };
};

/**
 * Parse a PICTURE line (ADR 0020): the seven row masks of
 * the picture the run was shown, as decimal integers. The
 * masks are unbounded, so they travel as bigints; a part
 * counts only when it round-trips exactly, and any other
 * line is no picture at all.
 */
const parsePictureLine = (line: string): readonly bigint[] | null => {
  const parts = line.slice('PICTURE '.length).split(' ');
  if (parts.length !== 7) {
    return null;
  }
  const rows = parts.map((part) => {
    try {
      const value = BigInt(part);
      return String(value) === part ? value : null;
    } catch {
      return null;
    }
  });
  return rows.every((row) => row !== null) ? rows : null;
};

/** An evaluation's bridge text split into its display line, its recorded sounds and its shown picture (ADRs 0019 and 0020): the bridge appends the SOUNDS line, then the PICTURE line, after the display line. */
const splitOutcome = (
  text: string,
): {
  readonly display: string;
  readonly sounds: readonly SoundEvent[];
  readonly picture: readonly bigint[] | null;
} => {
  const pictureAt = text.lastIndexOf('\nPICTURE ');
  const picture = pictureAt < 0 ? null : parsePictureLine(text.slice(pictureAt + 1));
  const split = splitSounds(pictureAt < 0 ? text : text.slice(0, pictureAt));
  return { display: split.display, sounds: split.sounds, picture };
};

/** The core the page booted with, read from the bridge global. */
export const loadCore = (): Core => {
  const bridge = globalThis.fc1500;
  return {
    evaluate: (definitions, expression, budget) => {
      const result = call(
        bridge?.evaluate,
        definitions,
        expression,
        configText(budget, liveClockSeconds()),
      );
      if (!result.ok) {
        return result;
      }
      const split = splitOutcome(result.text);
      playSounds(split.sounds);
      return split.picture === null
        ? { ok: true, text: split.display }
        : { ok: true, text: split.display, picture: split.picture };
    },
    checkDefinition: (definition) => call(bridge?.checkDefinition, definition, '', ''),
    checkName: (definitions, name) => call(bridge?.checkName, definitions, name, ''),
  };
};

/** The inspector's bridge call: a program text and a step count, answered by a snapshot text or an error line. */
export type InspectFunction = (source: string, steps: string) => CoreResult;

/**
 * The inspect call the page booted with, read from the
 * bridge global. The budget is read at each call from the
 * given source - the device session's expansion state (SPEC
 * 5.8) - so the inspector runs under the configuration the
 * module selects, as the device does; the clock reading is
 * read from its own source, the reading the panel fixed
 * for the run (SPEC 5.7).
 */
export const loadInspect = (
  currentBudget: () => string,
  currentClock: () => number,
): InspectFunction => {
  const bridge = globalThis.fc1500;
  return (source, steps) =>
    call(bridge?.inspect, source, steps, configText(currentBudget(), currentClock()));
};

/** The value-tree bridge call (SPEC 5.7): a program text and a query - a step count and a value address in one text, as the bridge packs them (ADR 0012) - answered by a tree text or an error line. */
export type InspectValueFunction = (source: string, query: string) => CoreResult;

/** The inspectValue call the page booted with, read from the bridge global; the budget and the clock reading are read at each call, as the inspector's are. */
export const loadInspectValue = (
  currentBudget: () => string,
  currentClock: () => number,
): InspectValueFunction => {
  const bridge = globalThis.fc1500;
  return (source, query) =>
    call(bridge?.inspectValue, source, query, configText(currentBudget(), currentClock()));
};

/** The listing bridge call (SPEC 5.7): a program text, answered by its canonical disassembly or the assembly error line. */
export type DisassembleFunction = (source: string) => CoreResult;

/** The disassemble call the page booted with, read from the bridge global. */
export const loadDisassemble = (): DisassembleFunction => {
  const bridge = globalThis.fc1500;
  return (source) => call(bridge?.disassemble, source, '', '');
};

/** The stepOver call the page booted with: the inspector's call shape, answered by the snapshot the step over lands on. */
export const loadStepOver = (
  currentBudget: () => string,
  currentClock: () => number,
): InspectFunction => {
  const bridge = globalThis.fc1500;
  return (source, steps) =>
    call(bridge?.stepOver, source, steps, configText(currentBudget(), currentClock()));
};

/** The stepOut call the page booted with: the inspector's call shape, answered by the snapshot the step out lands on. */
export const loadStepOut = (
  currentBudget: () => string,
  currentClock: () => number,
): InspectFunction => {
  const bridge = globalThis.fc1500;
  return (source, steps) =>
    call(bridge?.stepOut, source, steps, configText(currentBudget(), currentClock()));
};

/** The runWatch call the page booted with: the inspector's call shape - the query packs the step count and the watch text - answered by the snapshot where the watch stops the run, or by the watch's refusal line. */
export const loadRunWatch = (
  currentBudget: () => string,
  currentClock: () => number,
): InspectFunction => {
  const bridge = globalThis.fc1500;
  return (source, query) =>
    call(bridge?.runWatch, source, query, configText(currentBudget(), currentClock()));
};

/** The console's evaluation call (SPEC 5.7): one expression, answered by its run in compound form or by the device's error line. The definitions and the budget are read at each call, from the device session as it stands. */
export type ConsoleRunFunction = (expression: string) => CoreResult;

/** The consoleRun call the page booted with, read from the bridge global; the clock source gives the reading the entry being evaluated takes, which the entry then keeps (SPEC 5.7). */
export const loadConsoleRun = (
  currentDefinitions: () => string,
  currentBudget: () => string,
  currentClock: () => number,
): ConsoleRunFunction => {
  const bridge = globalThis.fc1500;
  return (expression) =>
    call(
      bridge?.consoleRun,
      currentDefinitions(),
      expression,
      configText(currentBudget(), currentClock()),
    );
};

/** The program file check of SPEC 4.3: a file's text, answered by its definition count or an error line. */
export type CheckProgramFunction = (source: string) => CoreResult;

/** The checkProgram call the page booted with, read from the bridge global. */
export const loadCheckProgram = (): CheckProgramFunction => {
  const bridge = globalThis.fc1500;
  return (source) => call(bridge?.checkProgram, source, '', '');
};

/** The plotter's tree print of SPEC 5.9: an expression, answered by the tree's lines or the error line. */
export type PlotTreeFunction = (expression: string) => CoreResult;

/** The plotTree call the page booted with, read from the bridge global. */
export const loadPlotTree = (): PlotTreeFunction => {
  const bridge = globalThis.fc1500;
  return (expression) => call(bridge?.plotTree, expression, '', '');
};

/** The plotter's trace print of SPEC 5.9: the definitions and an expression, answered by the trace's lines or the error line. */
export type PlotTraceFunction = (definitions: string, expression: string) => CoreResult;

/**
 * The plotTrace call the page booted with, read from the
 * bridge global. The budget is read at each call from the
 * given source, as the inspector's is (SPEC 5.8).
 */
export const loadPlotTrace = (currentBudget: () => string): PlotTraceFunction => {
  const bridge = globalThis.fc1500;
  return (definitions, expression) =>
    call(
      bridge?.plotTrace,
      definitions,
      expression,
      configText(currentBudget(), liveClockSeconds()),
    );
};
