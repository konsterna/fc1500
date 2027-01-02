import { describe, expect, it } from 'vitest';

import type { CoreResult } from '../src/session';
import type { InspectFunction, InspectValueFunction } from '../src/core';
import {
  createInspector,
  frameHeadline,
  parseSnapshot,
  parseValueTree,
  pause,
  refresh,
  resetInspector,
  runTick,
  runToWatch,
  scrubTo,
  selectFrame,
  setSource,
  setWatch,
  startRun,
  stepBack,
  stepOnce,
  stepOut,
  stepOver,
  toggleValue,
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
  'STATUS running\nSTEPS 14\nCELLS 4\nAT b1 0\nE 4\nE <CLOSURE>\nC LD 0\nC RTN\n' +
  'D CALL\nDS 5\nDE 5\nDE <CLOSURE>\nDC MUL\nDC JOIN\n' +
  'D BRANCH\nDC RTN\n' +
  'D CALL\nDE <CLOSURE>\nDC STOP\n';

/** The (1 2) pair at the halt of the list program, and its tail, as value trees. */
const pairTreeText =
  'NODE pair @1 (1 2)\nCHILD head int - - 1\nCHILD tail pair @0 X (2)\n';
const tailTreeText = 'NODE pair @0 (2)\nCHILD head int - - 2\nCHILD tail nil - - NIL\n';

/** A fake value-tree bridge: canned answers by query, an error for anything else. */
const fakeInspectValue: InspectValueFunction = (_source, query) => {
  if (query === '6 S 0') {
    return { ok: true, text: pairTreeText };
  }
  if (query === '6 S 0 tail') {
    return { ok: true, text: tailTreeText };
  }
  return { ok: false, text: 'ERROR: NO SUCH VALUE' };
};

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
      at: null,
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
    expect(snap?.at).toEqual({ block: 'b1', offset: 0 });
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
    expect(parseSnapshot('STATUS running\nSTEPS 0\nCELLS 0\nAT b1\n')).toBeNull();
    expect(parseSnapshot('STATUS running\nSTEPS 0\nCELLS 0\nAT b1 x\n')).toBeNull();
    expect(parseSnapshot('STATUS running\nSTEPS 0\nCELLS 0\nAT main 0\nAT main 1\n')).toBeNull();
    expect(parseSnapshot('STATUS running\nSTEPS 0\nCELLS 0\nS 1\nAT main 0\n')).toBeNull();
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

describe('parseValueTree', () => {
  it('parses a pair tree with its children', () => {
    expect(parseValueTree(pairTreeText)).toEqual({
      kind: 'pair',
      address: 1,
      display: '(1 2)',
      children: [
        { step: 'head', kind: 'int', address: null, expandable: false, reference: false, display: '1' },
        { step: 'tail', kind: 'pair', address: 0, expandable: true, reference: false, display: '(2)' },
      ],
    });
  });

  it('parses a closure tree: the code a leaf, the environment knot a reference', () => {
    const node = parseValueTree(
      'NODE closure @1 <CLOSURE>\nCHILD code code - - (LD 0 RTN)\nCHILD env0 closure @1 R <CLOSURE>\n',
    );
    expect(node?.children).toEqual([
      { step: 'code', kind: 'code', address: null, expandable: false, reference: false, display: '(LD 0 RTN)' },
      { step: 'env0', kind: 'closure', address: 1, expandable: false, reference: true, display: '<CLOSURE>' },
    ]);
  });

  it('parses a leaf tree', () => {
    expect(parseValueTree('NODE int - 4\n')).toEqual({
      kind: 'int',
      address: null,
      display: '4',
      children: [],
    });
  });

  it('rejects malformed trees', () => {
    expect(parseValueTree('')).toBeNull();
    expect(parseValueTree('CHILD head int - - 1\n')).toBeNull();
    expect(parseValueTree('NODE pair @1\n')).toBeNull();
    expect(parseValueTree('NODE widget - 4\n')).toBeNull();
    expect(parseValueTree('NODE pair @x (1 2)\n')).toBeNull();
    expect(parseValueTree('NODE pair @1 (1 2)\nCHILD head int - Q 1\n')).toBeNull();
    expect(parseValueTree('NODE pair @1 (1 2)\nCHILD middle int - - 1\n')).toBeNull();
    expect(parseValueTree('NODE pair @1 (1 2)\nS 1\n')).toBeNull();
  });
});

describe('value expansion', () => {
  it('expands and collapses a value, fetching its tree once', () => {
    const at6 = refresh({ ...createInspector('list\n'), steps: 6 }, fakeInspect());
    const opened = toggleValue(at6, fakeInspectValue, 'S 0');
    expect(opened.expanded).toEqual(['S 0']);
    expect(opened.valueNodes['S 0']?.display).toBe('(1 2)');
    const deeper = toggleValue(opened, fakeInspectValue, 'S 0 tail');
    expect(deeper.expanded).toEqual(['S 0', 'S 0 tail']);
    const closed = toggleValue(deeper, fakeInspectValue, 'S 0');
    expect(closed.expanded).toEqual([]);
    expect(closed.valueNodes).toEqual({});
  });

  it('leaves the state alone when the value does not resolve', () => {
    const at6 = refresh({ ...createInspector('list\n'), steps: 6 }, fakeInspect());
    const tried = toggleValue(at6, fakeInspectValue, 'S 9');
    expect(tried.expanded).toEqual([]);
    expect(tried.valueNodes).toEqual({});
  });

  it('collapses every expansion when the panel refreshes', () => {
    const at6 = refresh({ ...createInspector('list\n'), steps: 6 }, fakeInspect());
    const opened = toggleValue(at6, fakeInspectValue, 'S 0');
    const stepped = stepOnce(opened, fakeInspect());
    expect(stepped.expanded).toEqual([]);
    expect(stepped.valueNodes).toEqual({});
  });
});

describe('call-wise steps', () => {
  const overText = 'STATUS running\nSTEPS 76\nCELLS 8\nS 120\nC STOP\n';
  const outText = 'STATUS running\nSTEPS 73\nCELLS 8\nS 24\nS 5\nC MUL\nC JOIN\n';
  const fakeOver: InspectFunction = (_source, steps) =>
    steps === '3' ? { ok: true, text: overText } : { ok: false, text: 'ERROR: CORE FAULT' };
  const fakeOut: InspectFunction = (_source, steps) =>
    steps === '14' ? { ok: true, text: outText } : { ok: false, text: 'ERROR: CORE FAULT' };

  it('steps over to the snapshot the core lands on, adopting its step count', () => {
    const at3 = refresh({ ...createInspector('x\n'), steps: 3 }, fakeInspect());
    const landed = stepOver(at3, fakeOver);
    expect(landed.steps).toBe(76);
    expect(landed.snapshot?.steps).toBe(76);
    expect(landed.snapshot?.stack).toEqual(['120']);
    expect(landed.running).toBe(false);
    expect(landed.error).toBeNull();
  });

  it('steps out the same way', () => {
    const at14 = refresh({ ...createInspector('x\n'), steps: 14 }, fakeInspect());
    const landed = stepOut(at14, fakeOut);
    expect(landed.steps).toBe(73);
    expect(landed.snapshot?.control).toEqual(['MUL', 'JOIN']);
  });

  it('shows the error line when a call-wise step fails', () => {
    const at3 = refresh({ ...createInspector('x\n'), steps: 3 }, fakeInspect());
    const landed = stepOver(at3, fakeOut);
    expect(landed.snapshot).toBeNull();
    expect(landed.error).toBe('ERROR: CORE FAULT');
  });
});

describe('rewind and watches', () => {
  const watchText =
    'STATUS running\nSTEPS 53\nCELLS 8\nS <CLOSURE>\nS 0\nC AP\nC MUL\nC JOIN\n';
  const fakeWatch: InspectFunction = (_source, query) =>
    query === '0 fact 0'
      ? { ok: true, text: watchText }
      : { ok: false, text: 'ERROR: NO SUCH BLOCK nosuch' };

  it('tracks the furthest step a run has reached', () => {
    const atHalt = refresh({ ...createInspector('x\n'), steps: 77 }, fakeInspect());
    expect(atHalt.furthest).toBe(77);
    const back = stepBack(atHalt, fakeInspect());
    expect(back.steps).toBe(76);
    expect(back.furthest).toBe(77);
  });

  it('steps back to the very state the forward run passed through', () => {
    const at14 = refresh({ ...createInspector('x\n'), steps: 14 }, fakeInspect());
    const back = stepBack(at14, fakeInspect());
    const at13 = refresh({ ...createInspector('x\n'), steps: 13 }, fakeInspect());
    expect(back.steps).toBe(13);
    expect(back.snapshot).toEqual(at13.snapshot);
    const at0 = refresh(createInspector('x\n'), fakeInspect());
    expect(stepBack(at0, fakeInspect()).steps).toBe(0);
  });

  it('scrubs to any reached step, clamped to the run’s bounds', () => {
    const state = createInspector('x\n');
    const scrubbed = scrubTo(state, fakeInspect(), 14);
    expect(scrubbed.steps).toBe(14);
    expect(scrubbed.snapshot?.steps).toBe(14);
    expect(scrubTo(state, fakeInspect(), -3).steps).toBe(0);
  });

  it('runs to a watch and settles where it stops', () => {
    const watching = setWatch(createInspector('x\n'), 'fact 0');
    expect(watching.watch).toBe('fact 0');
    const landed = runToWatch(watching, fakeWatch);
    expect(landed.steps).toBe(53);
    expect(landed.snapshot?.control).toEqual(['AP', 'MUL', 'JOIN']);
    expect(landed.furthest).toBe(53);
    expect(landed.running).toBe(false);
  });

  it('shows a watch’s refusal as the panel’s error', () => {
    const watching = setWatch(createInspector('x\n'), 'nosuch');
    const landed = runToWatch(watching, fakeWatch);
    expect(landed.snapshot).toBeNull();
    expect(landed.error).toBe('ERROR: NO SUCH BLOCK nosuch');
  });

  it('does nothing without a watch', () => {
    const state = createInspector('x\n');
    expect(runToWatch(state, fakeWatch)).toBe(state);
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
