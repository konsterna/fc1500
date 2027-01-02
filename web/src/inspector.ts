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

import type { InspectFunction, InspectValueFunction } from './core';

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

/** The current instruction's place in the listing (SPEC 5.7): a block name - main, or a disassembly block - and the offset of the instruction the control list continues at. */
export type AtPlace = {
  readonly block: string;
  readonly offset: number;
};

/** The registers and counters every snapshot carries. */
type SnapshotBase = {
  readonly steps: number;
  readonly cells: number;
  readonly stack: readonly string[];
  readonly env: readonly string[];
  readonly control: readonly string[];
  readonly dump: readonly FrameSnapshot[];
  readonly at: AtPlace | null;
};

/** One moment of a stepped run, as the panel shows it. */
export type Snapshot = SnapshotBase &
  (
    | { readonly status: 'running' }
    | { readonly status: 'halted'; readonly value: string }
    | { readonly status: 'faulted'; readonly fault: string }
  );

/** A value's kind in the tree form of the core: the register kinds, and code for a closure's code child. */
export type ValueKind = 'int' | 'bool' | 'text' | 'nil' | 'pair' | 'closure' | 'dummy' | 'code';

/** One component of an expanded value: the step that reaches it, and whether it expands further or is a reference to a cell already on its path. */
export type ValueChild = {
  readonly step: string;
  readonly kind: ValueKind;
  readonly address: number | null;
  readonly expandable: boolean;
  readonly reference: boolean;
  readonly display: string;
};

/** One value rendered one level deep by the core (SPEC 5.7): its kind, its cell address if it is heap-backed, its display form, and its components. */
export type ValueNode = {
  readonly kind: ValueKind;
  readonly address: number | null;
  readonly display: string;
  readonly children: readonly ValueChild[];
};

/** The panel's state: the program, the steps asked for, what the last call answered, which dump frame is selected, and the value expansions (paths opened, and the trees fetched for them). */
export type InspectorState = {
  readonly source: string;
  readonly steps: number;
  readonly snapshot: Snapshot | null;
  readonly error: string | null;
  readonly running: boolean;
  readonly selectedFrame: number;
  readonly expanded: readonly string[];
  readonly valueNodes: Readonly<Record<string, ValueNode>>;
  readonly furthest: number;
  readonly watch: string;
};

/** A fresh panel over a program: nothing asked, nothing shown yet. */
export const createInspector = (source: string): InspectorState => ({
  source,
  steps: 0,
  snapshot: null,
  error: null,
  running: false,
  selectedFrame: 0,
  expanded: [],
  valueNodes: {},
  furthest: 0,
  watch: '',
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
  readonly at: AtPlace | null;
  readonly atSeen: boolean;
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
  at: null,
  atSeen: false,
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
  if (line.startsWith('AT ')) {
    const parts = line.slice('AT '.length).split(' ');
    const name = parts.at(0) ?? '';
    const offset = parts.length === 2 ? parseCount(parts.at(1) ?? '') : null;
    const nameOk =
      name === 'main' ||
      (name.startsWith('b') && name.length > 1 && parseCount(name.slice(1)) !== null);
    const inPlace =
      !draft.atSeen &&
      draft.value === null &&
      draft.fault === null &&
      draft.stack.length === 0 &&
      draft.env.length === 0 &&
      draft.control.length === 0 &&
      draft.frames.length === 0;
    return inPlace && nameOk && offset !== null
      ? { ...draft, at: { block: name, offset }, atSeen: true }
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
    at: draft.at,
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
    return {
      ...state,
      snapshot: null,
      error: result.text,
      running: false,
      selectedFrame: 0,
      expanded: [],
      valueNodes: {},
    };
  }
  const snapshot = parseSnapshot(result.text);
  if (snapshot === null) {
    return {
      ...state,
      snapshot: null,
      error: 'ERROR: CORE FAULT',
      running: false,
      selectedFrame: 0,
      expanded: [],
      valueNodes: {},
    };
  }
  const keepRunning =
    state.running && snapshot.status === 'running' && state.steps < STEP_CAP;
  return {
    ...state,
    snapshot,
    error: null,
    running: keepRunning,
    selectedFrame: clampSelection(state.selectedFrame, snapshot),
    expanded: [],
    valueNodes: {},
    furthest: Math.max(state.furthest, snapshot.steps),
  };
};

/**
 * Settle a call-wise step (SPEC 5.7): the core answers with
 * the snapshot it lands on, and the panel adopts that
 * snapshot and its step count. An error line, or an answer
 * that does not parse, replaces the snapshot, as in a
 * refresh.
 */
const settle = (state: InspectorState, result: ReturnType<InspectFunction>): InspectorState => {
  if (!result.ok) {
    return {
      ...state,
      snapshot: null,
      error: result.text,
      running: false,
      selectedFrame: 0,
      expanded: [],
      valueNodes: {},
    };
  }
  const snapshot = parseSnapshot(result.text);
  if (snapshot === null) {
    return {
      ...state,
      snapshot: null,
      error: 'ERROR: CORE FAULT',
      running: false,
      selectedFrame: 0,
      expanded: [],
      valueNodes: {},
    };
  }
  return {
    ...state,
    snapshot,
    steps: snapshot.steps,
    error: null,
    running: false,
    selectedFrame: clampSelection(state.selectedFrame, snapshot),
    expanded: [],
    valueNodes: {},
    furthest: Math.max(state.furthest, snapshot.steps),
  };
};

/** Step over one call (SPEC 5.7): the core replays to the panel's step count and moves by the call that stands there. */
export const stepOver = (state: InspectorState, step: InspectFunction): InspectorState =>
  settle(state, step(state.source, String(state.steps)));

/** Step out of the current call (SPEC 5.7): the core replays to the panel's step count and runs to the current call's return. */
export const stepOut = (state: InspectorState, step: InspectFunction): InspectorState =>
  settle(state, step(state.source, String(state.steps)));

/**
 * Step back one step (SPEC 5.7): the same replay, one step
 * earlier - the state shown is the very state the forward
 * run passed through at that step. At step 0 the panel
 * stays where it is.
 */
export const stepBack = (state: InspectorState, inspect: InspectFunction): InspectorState =>
  refresh({ ...state, steps: Math.max(0, state.steps - 1), running: false }, inspect);

/** Scrub to a step (SPEC 5.7): any step up to the furthest the run has reached, clamped to the panel's bounds. */
export const scrubTo = (
  state: InspectorState,
  inspect: InspectFunction,
  steps: number,
): InspectorState =>
  refresh(
    { ...state, steps: Math.min(Math.max(0, steps), STEP_CAP), running: false },
    inspect,
  );

/** Record the watch text the panel's field holds, as typed: the core reads it when the watch runs. */
export const setWatch = (state: InspectorState, watch: string): InspectorState => ({
  ...state,
  watch,
});

/**
 * Run to the watch (SPEC 5.7): the core replays to the
 * panel's step count and runs until the watch stops it,
 * answering with the snapshot there, which the panel
 * settles on - or with the watch's refusal line. Without a
 * watch text the panel does nothing.
 */
export const runToWatch = (
  state: InspectorState,
  runWatchFn: InspectFunction,
): InspectorState => {
  if (state.watch.trim() === '') {
    return state;
  }
  return settle(state, runWatchFn(state.source, `${String(state.steps)} ${state.watch}`));
};

/** Select a dump frame to inspect: the index clamps to the frames the current snapshot holds. */
export const selectFrame = (state: InspectorState, index: number): InspectorState => ({
  ...state,
  selectedFrame: clampSelection(index, state.snapshot),
});

/** A frame's one-line name in the frame list: its kind and the head of its control list. */
export const frameHeadline = (frame: FrameSnapshot): string =>
  `${frame.kind === 'call' ? 'CALL' : 'BRANCH'} ${frame.control.at(0) ?? '(END)'}`;

/** A kind word of the tree form, or null: the set is fixed by the core. */
const parseKind = (text: string): ValueKind | null => {
  switch (text) {
    case 'int':
    case 'bool':
    case 'text':
    case 'nil':
    case 'pair':
    case 'closure':
    case 'dummy':
    case 'code':
      return text;
    default:
      return null;
  }
};

/** A run of decimal digits, or not: read character by character. */
const isDigits = (text: string): boolean =>
  text !== '' && Array.from(text).every((char) => char >= '0' && char <= '9');

/** An address field of the tree form: - for no cell, @n for a cell, and anything else is not the form. */
const parseAddressField = (text: string): { readonly valid: boolean; readonly address: number | null } => {
  if (text === '-') {
    return { valid: true, address: null };
  }
  if (text.startsWith('@') && isDigits(text.slice(1))) {
    return { valid: true, address: Number(text.slice(1)) };
  }
  return { valid: false, address: null };
};

/** A step word of the tree form: head, tail, code, or envN for a closure's environment entry. */
const isStepWord = (text: string): boolean =>
  text === 'head' ||
  text === 'tail' ||
  text === 'code' ||
  (text.startsWith('env') && isDigits(text.slice(3)));

/** Split a tree line into its first fields and the display text that follows, which may itself contain spaces. */
const splitFields = (line: string, fields: number): readonly string[] | null => {
  const parts = line.split(' ');
  if (parts.length <= fields) {
    return null;
  }
  const head = parts.slice(0, fields);
  const display = parts.slice(fields).join(' ');
  return display === '' ? null : [...head, display];
};

/** Parse one CHILD line of a tree, or null. */
const parseChildLine = (line: string): ValueChild | null => {
  const fields = splitFields(line, 5);
  if (fields?.[0] !== 'CHILD') {
    return null;
  }
  const step = fields[1] ?? '';
  const kind = parseKind(fields[2] ?? '');
  const address = parseAddressField(fields[3] ?? '');
  const flag = fields[4] ?? '';
  if (!isStepWord(step) || kind === null || !address.valid) {
    return null;
  }
  if (flag !== 'X' && flag !== 'R' && flag !== '-') {
    return null;
  }
  return {
    step,
    kind,
    address: address.address,
    expandable: flag === 'X',
    reference: flag === 'R',
    display: fields[5] ?? '',
  };
};

/**
 * Parse a value tree text (the line form of the core's
 * valueTreeText): one NODE line, then one CHILD line per
 * component, and nothing else. Returns null for anything
 * that is not exactly that form.
 */
export const parseValueTree = (text: string): ValueNode | null => {
  const lines = text.split('\n');
  const body = lines.at(-1) === '' ? lines.slice(0, -1) : lines;
  const nodeLine = body.at(0);
  if (nodeLine === undefined) {
    return null;
  }
  const fields = splitFields(nodeLine, 3);
  if (fields?.[0] !== 'NODE') {
    return null;
  }
  const kind = parseKind(fields[1] ?? '');
  const address = parseAddressField(fields[2] ?? '');
  if (kind === null || !address.valid) {
    return null;
  }
  const childLines = body.slice(1);
  const children = childLines.flatMap((line) => {
    const child = parseChildLine(line);
    return child === null ? [] : [child];
  });
  if (children.length !== childLines.length) {
    return null;
  }
  return { kind, address: address.address, display: fields[3] ?? '', children };
};

/**
 * Open or close a value's expansion (SPEC 5.7). Opening asks
 * the core for the value's tree at the panel's current step
 * count - unless it is already fetched - and records the
 * path as open; closing drops the path and every path under
 * it, with their trees. A value that does not resolve, or an
 * answer that does not parse, leaves the state as it was.
 */
/** A view onto expandable values: the open paths and the trees fetched for them. The inspector's state and each console entry both hold one. */
export type ValueView = {
  readonly expanded: readonly string[];
  readonly valueNodes: Readonly<Record<string, ValueNode>>;
};

/**
 * Open or close one path in a value view. Closing drops
 * the path and every path under it, with their trees.
 * Opening uses the fetched tree when the view already
 * holds it, and otherwise asks fetchNode, which answers
 * null for a value that does not resolve - and the view
 * stays as it was.
 */
export const toggleInView = (
  view: ValueView,
  fetchNode: (path: string) => ValueNode | null,
  path: string,
): ValueView => {
  if (view.expanded.includes(path)) {
    const kept = view.expanded.filter(
      (open) => open !== path && !open.startsWith(`${path} `),
    );
    const nodes = Object.fromEntries(
      Object.entries(view.valueNodes).filter(
        ([key]) => key !== path && !key.startsWith(`${path} `),
      ),
    );
    return { expanded: kept, valueNodes: nodes };
  }
  if (view.valueNodes[path] !== undefined) {
    return { expanded: [...view.expanded, path], valueNodes: view.valueNodes };
  }
  const node = fetchNode(path);
  if (node === null) {
    return view;
  }
  return {
    expanded: [...view.expanded, path],
    valueNodes: { ...view.valueNodes, [path]: node },
  };
};

/**
 * Open or close a value's expansion in the inspector
 * (SPEC 5.7): the tree comes from the core at the panel's
 * current step count, unless it is already fetched.
 */
export const toggleValue = (
  state: InspectorState,
  inspectValue: InspectValueFunction,
  path: string,
): InspectorState => {
  const view = toggleInView(
    state,
    (candidate) => {
      const result = inspectValue(state.source, `${String(state.steps)} ${candidate}`);
      return result.ok ? parseValueTree(result.text) : null;
    },
    path,
  );
  if (view.expanded === state.expanded && view.valueNodes === state.valueNodes) {
    return state;
  }
  return { ...state, expanded: view.expanded, valueNodes: view.valueNodes };
};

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
): InspectorState =>
  refresh({ ...state, steps: 0, running: false, furthest: 0 }, inspect);

/** A new program text: a fresh panel over it, loaded at once. */
export const setSource = (source: string, inspect: InspectFunction): InspectorState =>
  refresh(createInspector(source), inspect);
