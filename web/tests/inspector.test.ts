import { describe, expect, it } from 'vitest';

import type { CoreResult } from '../src/session';
import {
  createInspector,
  parseSnapshot,
  pause,
  refresh,
  resetInspector,
  runTick,
  setSource,
  startRun,
  stepOnce,
  STEP_CAP,
  type InspectorState,
} from '../src/inspector';

const runningText = (steps: number): string =>
  `STATUS running\nSTEPS ${String(steps)}\nCELLS 2\nS <CLOSURE>\nS 5\nE <DUMMY>\nC RAP\nC STOP\n`;

const haltedText =
  'STATUS halted\nSTEPS 77\nCELLS 8\nVALUE 120\nS 120\nE <CLOSURE>\nC STOP\n';

const faultedText =
  'STATUS faulted\nSTEPS 3\nCELLS 0\nFAULT ERROR: DIVISION BY ZERO\nS 0\nS 1\nC DIV\nC STOP\n';

/** A fake bridge: canned answers by step count, or one fixed result. */
const fakeInspect =
  (fixed?: CoreResult) =>
  (source: string, steps: string): CoreResult => {
    if (fixed !== undefined) {
      return fixed;
    }
    if (source.includes('BOGUS')) {
      return { ok: false, text: 'ASSEMBLY ERROR LINE 1: UNKNOWN MNEMONIC BOGUS' };
    }
    if (steps === '77') {
      return { ok: true, text: haltedText };
    }
    const count = Number(steps);
    return { ok: true, text: runningText(Number.isNaN(count) ? 0 : count) };
  };

const loaded = (state: InspectorState): InspectorState => refresh(state, fakeInspect());

describe('parseSnapshot', () => {
  it('parses a running snapshot', () => {
    expect(parseSnapshot(runningText(3))).toEqual({
      status: 'running',
      steps: 3,
      cells: 2,
      stack: ['<CLOSURE>', '5'],
      env: ['<DUMMY>'],
      control: ['RAP', 'STOP'],
      dump: [],
    });
  });

  it('parses a halted snapshot with its value', () => {
    const snap = parseSnapshot(haltedText);
    expect(snap?.status).toBe('halted');
    expect(snap?.steps).toBe(77);
    if (snap?.status === 'halted') {
      expect(snap.value).toBe('120');
    }
  });

  it('parses a faulted snapshot with its fault line', () => {
    const snap = parseSnapshot(faultedText);
    expect(snap?.status).toBe('faulted');
    if (snap?.status === 'faulted') {
      expect(snap.fault).toBe('ERROR: DIVISION BY ZERO');
    }
    expect(snap?.stack).toEqual(['0', '1']);
  });

  it('rejects malformed texts', () => {
    expect(parseSnapshot('')).toBeNull();
    expect(parseSnapshot('STATUS sideways\nSTEPS 0\nCELLS 0\n')).toBeNull();
    expect(parseSnapshot('STEPS 0\nCELLS 0\n')).toBeNull();
    expect(parseSnapshot('STATUS running\nCELLS 0\n')).toBeNull();
    expect(parseSnapshot('STATUS running\nSTEPS x\nCELLS 0\n')).toBeNull();
    expect(parseSnapshot('STATUS running\nSTEPS -1\nCELLS 0\n')).toBeNull();
    expect(parseSnapshot('STATUS running\nSTEPS 0\nCELLS 0\nVALUE 1\n')).toBeNull();
    expect(parseSnapshot('STATUS halted\nSTEPS 0\nCELLS 0\n')).toBeNull();
    expect(parseSnapshot('STATUS running\nSTEPS 0\nCELLS 0\nX 1\n')).toBeNull();
    expect(parseSnapshot('STATUS running\nSTATUS halted\nSTEPS 0\nCELLS 0\nVALUE 1\n')).toBeNull();
  });
});

describe('inspector state', () => {
  it('loads the initial state on refresh', () => {
    const state = loaded(createInspector('DUM\n'));
    expect(state.snapshot?.steps).toBe(0);
    expect(state.error).toBeNull();
    expect(state.running).toBe(false);
  });

  it('steps one instruction at a time', () => {
    const state = stepOnce(loaded(createInspector('DUM\n')), fakeInspect());
    expect(state.steps).toBe(1);
    expect(state.snapshot?.steps).toBe(1);
  });

  it('runs in chunks and stops at the halt', () => {
    const started = startRun(loaded(createInspector('DUM\n')));
    expect(started.running).toBe(true);
    const state = runTick(started, fakeInspect());
    expect(state.steps).toBe(10);
    expect(state.running).toBe(true);
    // Stepping straight to the halt: a state at 67 runs to 77.
    const near = refresh({ ...state, steps: 67, running: true }, fakeInspect());
    const done = runTick(near, fakeInspect());
    expect(done.steps).toBe(77);
    expect(done.snapshot?.status).toBe('halted');
    expect(done.running).toBe(false);
  });

  it('pauses and resets', () => {
    const running = startRun(loaded(createInspector('DUM\n')));
    expect(pause(running).running).toBe(false);
    const stepped = stepOnce(loaded(createInspector('DUM\n')), fakeInspect());
    const reset = resetInspector(stepped, fakeInspect());
    expect(reset.steps).toBe(0);
    expect(reset.snapshot?.steps).toBe(0);
  });

  it('clamps the run at the step cap', () => {
    const near = refresh(
      { ...createInspector('DUM\n'), steps: STEP_CAP - 5, running: true },
      fakeInspect(),
    );
    const done = runTick(near, fakeInspect());
    expect(done.steps).toBe(STEP_CAP);
    expect(done.running).toBe(false);
  });

  it('shows an assembly error and no snapshot for a bad program', () => {
    const state = loaded(createInspector('BOGUS\n'));
    expect(state.snapshot).toBeNull();
    expect(state.error).toBe('ASSEMBLY ERROR LINE 1: UNKNOWN MNEMONIC BOGUS');
  });

  it('treats an unparseable snapshot as a core fault', () => {
    const state = refresh(createInspector('DUM\n'), fakeInspect({ ok: true, text: 'garbage' }));
    expect(state.snapshot).toBeNull();
    expect(state.error).toBe('ERROR: CORE FAULT');
  });

  it('resets everything when the source changes', () => {
    const changed = setSource('BOGUS\n', fakeInspect());
    expect(changed.steps).toBe(0);
    expect(changed.error).toBe('ASSEMBLY ERROR LINE 1: UNKNOWN MNEMONIC BOGUS');
    const good = setSource('DUM\n', fakeInspect());
    expect(good.error).toBeNull();
    expect(good.snapshot?.steps).toBe(0);
  });
});
