import { describe, expect, it } from 'vitest';

import type { CoreResult } from '../src/session';
import {
  createInspector,
  frameDetail,
  frameHeadline,
  parseSnapshot,
  pause,
  refresh,
  resetInspector,
  runTick,
  selectFrame,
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

/** The factorial at step 14, just after the recursive AP: three frames on the dump. */
const framedText =
  'STATUS running\nSTEPS 14\nCELLS 4\nE 4\nE <CLOSURE>\nC LD 0\nC RTN\n' +
  'D CALL\nDS 5\nDE 5\nDE <CLOSURE>\nDC MUL\nDC JOIN\n' +
  'D BRANCH\nDC RTN\n' +
  'D CALL\nDE <CLOSURE>\nDC STOP\n';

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
    if (steps === '14') {
      return { ok: true, text: framedText };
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

  it('parses the dump as frames with their own registers', () => {
    const snap = parseSnapshot(framedText);
    expect(snap?.dump).toEqual([
      { kind: 'call', stack: ['5'], env: ['5', '<CLOSURE>'], control: ['MUL', 'JOIN'] },
      { kind: 'branch', stack: [], env: [], control: ['RTN'] },
      { kind: 'call', stack: [], env: ['<CLOSURE>'], control: ['STOP'] },
    ]);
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
    expect(parseSnapshot('STATUS running\nSTEPS 0\nCELLS 0\nDS 5\n')).toBeNull();
    expect(parseSnapshot('STATUS running\nSTEPS 0\nCELLS 0\nD SIDEWAYS\n')).toBeNull();
    expect(parseSnapshot('STATUS running\nSTEPS 0\nCELLS 0\nD CALL\nS 1\n')).toBeNull();
  });
});

describe('frames', () => {
  it('headlines a frame with its kind and the head of its control', () => {
    expect(frameHeadline({ kind: 'call', stack: [], env: [], control: ['MUL', 'JOIN'] })).toBe(
      'CALL MUL',
    );
    expect(frameHeadline({ kind: 'branch', stack: [], env: [], control: ['RTN'] })).toBe(
      'BRANCH RTN',
    );
    expect(frameHeadline({ kind: 'call', stack: [], env: [], control: [] })).toBe('CALL (END)');
  });

  it('details a frame as its saved register lines', () => {
    expect(
      frameDetail({ kind: 'call', stack: ['5'], env: ['5', '<CLOSURE>'], control: ['MUL', 'JOIN'] }),
    ).toBe('S 5\nE 5\nE <CLOSURE>\nC MUL\nC JOIN');
    expect(frameDetail({ kind: 'branch', stack: [], env: [], control: ['RTN'] })).toBe('C RTN');
  });

  it('selects a frame, clamped to the dump, and keeps the selection while it stays in range', () => {
    const at14 = refresh({ ...createInspector('DUM\n'), steps: 14 }, fakeInspect());
    expect(at14.snapshot?.dump.length).toBe(3);
    expect(at14.selectedFrame).toBe(0);
    const picked = selectFrame(at14, 2);
    expect(picked.selectedFrame).toBe(2);
    expect(selectFrame(at14, 99).selectedFrame).toBe(2);
    expect(selectFrame(at14, -1).selectedFrame).toBe(0);
    const stepped = stepOnce(picked, fakeInspect());
    expect(stepped.selectedFrame).toBe(0);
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
