/**
 * The inspector panel (SPEC 5.7): an assembly program stepped
 * through the machine, with S / E / C / D, the heap occupancy
 * and the step count on show. The panel is a shell over the
 * bridge's inspect call (ADR 0013): it holds the program text
 * and the number of steps asked for so far, and every control
 * is a fresh call - Step asks for one more, Run asks for
 * chunks on a timer, Reset asks for zero. The snapshot comes
 * back as display text in the line form of Fc1500.Inspect and
 * is parsed structurally here, never trusted.
 */

import type { InspectFunction } from './core';

/** The program the panel opens with: the factorial of the conformance suite (SPEC 6, vector 14), verbatim. It halts with 120 in 77 steps using 8 cells. */
export const DEFAULT_SOURCE = `DUM
LDC 5
LDF fact
RAP
STOP

fact:
  LD 0
  LDC 0
  EQ
  SEL done recurse
  RTN

done:
  LDC 1
  JOIN

recurse:
  LD 0
  LD 0
  LDC 1
  SUB
  LD 1
  AP
  MUL
  JOIN
`;

/** How far one Run tick advances the machine. */
export const RUN_STEPS = 10;

/** The most steps the panel will ask for: past this, Run stops. */
export const STEP_CAP = 100000;

/** One dump frame, with its own saved registers (SPEC 5.7): a branch frame's stack and environment are always empty, since SEL saves nothing else. */
export type FrameSnapshot = {
  readonly kind: 'call' | 'branch';
  readonly stack: readonly string[];
  readonly env: readonly string[];
  readonly control: readonly string[];
};

/** The registers and counters every snapshot carries. */
type SnapshotBase = {
  readonly steps: number;
  readonly cells: number;
  readonly stack: readonly string[];
  readonly env: readonly string[];
  readonly control: readonly string[];
  readonly dump: readonly FrameSnapshot[];
};

/** One moment of a stepped run, as the panel shows it. */
export type Snapshot = SnapshotBase &
  (
    | { readonly status: 'running' }
    | { readonly status: 'halted'; readonly value: string }
    | { readonly status: 'faulted'; readonly fault: string }
  );

/** The panel's state: the program, the steps asked for, what the last call answered, and which dump frame is selected. */
export type InspectorState = {
  readonly source: string;
  readonly steps: number;
  readonly snapshot: Snapshot | null;
  readonly error: string | null;
  readonly running: boolean;
  readonly selectedFrame: number;
};

/** A fresh panel over a program: nothing asked, nothing shown yet. */
export const createInspector = (source: string): InspectorState => ({
  source,
  steps: 0,
  snapshot: null,
  error: null,
  running: false,
  selectedFrame: 0,
});

/** A non-negative decimal count, or null: read structurally, digit by digit. */
const parseCount = (text: string): number | null => {
  if (text === '' || !Array.from(text).every((char) => char >= '0' && char <= '9')) {
    return null;
  }
  const value = Number(text);
  return Number.isSafeInteger(value) ? value : null;
};

/** The parse in progress: each field set at most once, register entries in order, frames in order. */
type Draft = {
  readonly statusWord: string | null;
  readonly steps: number | null;
  readonly cells: number | null;
  readonly value: string | null;
  readonly fault: string | null;
  readonly stack: readonly string[];
  readonly env: readonly string[];
  readonly control: readonly string[];
  readonly frames: readonly FrameSnapshot[];
  readonly valid: boolean;
};

const emptyDraft: Draft = {
  statusWord: null,
  steps: null,
  cells: null,
  value: null,
  fault: null,
  stack: [],
  env: [],
  control: [],
  frames: [],
  valid: true,
};

const emptyFrame = (kind: FrameSnapshot['kind']): FrameSnapshot => ({
  kind,
  stack: [],
  env: [],
  control: [],
});

/** Apply a change to the frame under construction; a register line before any frame header is not the snapshot's form. */
const mapLastFrame = (draft: Draft, change: (frame: FrameSnapshot) => FrameSnapshot): Draft => {
  const last = draft.frames.at(-1);
  if (last === undefined) {
    return { ...draft, valid: false };
  }
  return { ...draft, frames: [...draft.frames.slice(0, -1), change(last)] };
};

const foldLine = (draft: Draft, line: string): Draft => {
  if (line.startsWith('STATUS ')) {
    return draft.statusWord === null
      ? { ...draft, statusWord: line.slice('STATUS '.length) }
      : { ...draft, valid: false };
  }
  if (line.startsWith('STEPS ')) {
    return draft.steps === null
      ? { ...draft, steps: parseCount(line.slice('STEPS '.length)) }
      : { ...draft, valid: false };
  }
  if (line.startsWith('CELLS ')) {
    return draft.cells === null
      ? { ...draft, cells: parseCount(line.slice('CELLS '.length)) }
      : { ...draft, valid: false };
  }
  if (line.startsWith('VALUE ')) {
    return draft.value === null
      ? { ...draft, value: line.slice('VALUE '.length) }
      : { ...draft, valid: false };
  }
  if (line.startsWith('FAULT ')) {
    return draft.fault === null
      ? { ...draft, fault: line.slice('FAULT '.length) }
      : { ...draft, valid: false };
  }
  if (line === 'D CALL' || line === 'D BRANCH') {
    return { ...draft, frames: [...draft.frames, emptyFrame(line === 'D CALL' ? 'call' : 'branch')] };
  }
  if (line.startsWith('DS ')) {
    return mapLastFrame(draft, (frame) => ({ ...frame, stack: [...frame.stack, line.slice(3)] }));
  }
  if (line.startsWith('DE ')) {
    return mapLastFrame(draft, (frame) => ({ ...frame, env: [...frame.env, line.slice(3)] }));
  }
  if (line.startsWith('DC ')) {
    return mapLastFrame(draft, (frame) => ({
      ...frame,
      control: [...frame.control, line.slice(3)],
    }));
  }
  if (line.startsWith('S ')) {
    return draft.frames.length === 0
      ? { ...draft, stack: [...draft.stack, line.slice(2)] }
      : { ...draft, valid: false };
  }
  if (line.startsWith('E ')) {
    return draft.frames.length === 0
      ? { ...draft, env: [...draft.env, line.slice(2)] }
      : { ...draft, valid: false };
  }
  if (line.startsWith('C ')) {
    return draft.frames.length === 0
      ? { ...draft, control: [...draft.control, line.slice(2)] }
      : { ...draft, valid: false };
  }
  return { ...draft, valid: false };
};

/**
 * Parse a snapshot text (the line form of Fc1500.Inspect).
 * Returns null for anything that is not exactly that form:
 * the header fields once each, VALUE only on a halt, FAULT
 * only on a fault, the live register lines before any frame,
 * then each frame as its header and its own register lines,
 * and nothing else.
 */
export const parseSnapshot = (text: string): Snapshot | null => {
  const lines = text.split('\n');
  const body = lines.at(-1) === '' ? lines.slice(0, -1) : lines;
  const draft = body.reduce(foldLine, emptyDraft);
  if (!draft.valid || draft.steps === null || draft.cells === null) {
    return null;
  }
  const base: SnapshotBase = {
    steps: draft.steps,
    cells: draft.cells,
    stack: draft.stack,
    env: draft.env,
    control: draft.control,
    dump: draft.frames,
  };
  switch (draft.statusWord) {
    case 'running':
      return draft.value === null && draft.fault === null ? { ...base, status: 'running' } : null;
    case 'halted':
      return draft.value !== null && draft.fault === null
        ? { ...base, status: 'halted', value: draft.value }
        : null;
    case 'faulted':
      return draft.fault !== null && draft.value === null
        ? { ...base, status: 'faulted', fault: draft.fault }
        : null;
    case null:
      return null;
    default:
      return null;
  }
};

/** Keep a frame selection inside the snapshot it selects from: the top frame when there is nothing to select. */
const clampSelection = (index: number, snapshot: Snapshot | null): number => {
  const count = snapshot?.dump.length ?? 0;
  if (count === 0 || index < 0) {
    return 0;
  }
  return Math.min(index, count - 1);
};

/**
 * Ask the core for the state's step count and record the
 * answer. An error line replaces the snapshot; a snapshot
 * text that does not parse is a core fault. A run in flight
 * ends when the machine halts or faults, or at the cap. The
 * frame selection survives while it still names a frame.
 */
export const refresh = (state: InspectorState, inspect: InspectFunction): InspectorState => {
  const result = inspect(state.source, String(state.steps));
  if (!result.ok) {
    return { ...state, snapshot: null, error: result.text, running: false, selectedFrame: 0 };
  }
  const snapshot = parseSnapshot(result.text);
  if (snapshot === null) {
    return { ...state, snapshot: null, error: 'ERROR: CORE FAULT', running: false, selectedFrame: 0 };
  }
  const keepRunning =
    state.running && snapshot.status === 'running' && state.steps < STEP_CAP;
  return {
    ...state,
    snapshot,
    error: null,
    running: keepRunning,
    selectedFrame: clampSelection(state.selectedFrame, snapshot),
  };
};

/** Select a dump frame to inspect: the index clamps to the frames the current snapshot holds. */
export const selectFrame = (state: InspectorState, index: number): InspectorState => ({
  ...state,
  selectedFrame: clampSelection(index, state.snapshot),
});

/** A frame's one-line name in the frame list: its kind and the head of its control list. */
export const frameHeadline = (frame: FrameSnapshot): string =>
  `${frame.kind === 'call' ? 'CALL' : 'BRANCH'} ${frame.control.at(0) ?? '(END)'}`;

/** A frame's saved registers as display lines, in the register notation of the panel. */
export const frameDetail = (frame: FrameSnapshot): string =>
  [
    ...frame.stack.map((value) => `S ${value}`),
    ...frame.env.map((value) => `E ${value}`),
    ...frame.control.map((instruction) => `C ${instruction}`),
  ].join('\n');

/** Step: one more instruction, any run paused. */
export const stepOnce = (state: InspectorState, inspect: InspectFunction): InspectorState =>
  refresh({ ...state, steps: state.steps + 1, running: false }, inspect);

/** One Run tick: a chunk more steps, while a run is in flight. */
export const runTick = (state: InspectorState, inspect: InspectFunction): InspectorState => {
  if (!state.running) {
    return state;
  }
  const target = Math.min(state.steps + RUN_STEPS, STEP_CAP);
  return refresh({ ...state, steps: target }, inspect);
};

/** Run: begin advancing, if the machine is still running. */
export const startRun = (state: InspectorState): InspectorState => ({
  ...state,
  running: state.snapshot?.status === 'running',
});

/** Pause: stop advancing, keep the state. */
export const pause = (state: InspectorState): InspectorState => ({ ...state, running: false });

/** Reset: back to the initial state. */
export const resetInspector = (
  state: InspectorState,
  inspect: InspectFunction,
): InspectorState => refresh({ ...state, steps: 0, running: false }, inspect);

/** A new program text: a fresh panel over it, loaded at once. */
export const setSource = (source: string, inspect: InspectFunction): InspectorState =>
  refresh(createInspector(source), inspect);
