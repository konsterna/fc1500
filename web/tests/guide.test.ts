import { describe, expect, it } from 'vitest';

import { GUIDE_STEPS, runGuideStep } from '../src/guide';
import {
  displayWindow,
  initialSession,
  type Core,
  type Session,
} from '../src/session';

/** A core double with the real one's contract, as in session.test.ts. */
const fakeCore: Core = {
  evaluate: (_definitions, expression) => {
    if (expression === '2 + 3 * 4') {
      return { ok: true, text: '14' };
    }
    if (expression === 'FACT(5)') {
      return { ok: true, text: '120' };
    }
    return { ok: false, text: `ERROR: UNDEFINED NAME ${expression}` };
  },
  checkDefinition: (definition) => {
    if (definition.startsWith('DEF FACT')) {
      return { ok: true, text: 'FACT' };
    }
    return { ok: false, text: 'ERROR: NO DEFINITION' };
  },
  checkName: (definitions, name) => {
    if (name === 'FACT' && definitions.includes('FACT')) {
      return { ok: true, text: '' };
    }
    return { ok: false, text: `ERROR: UNDEFINED NAME ${name}` };
  },
};

const runSteps = (count: number): Session =>
  GUIDE_STEPS.slice(0, count).reduce(
    (session, step) => runGuideStep(session, fakeCore, step),
    initialSession,
  );

const shown = (session: Session): string => displayWindow(session).text;

describe('the getting-started guide', () => {
  it('has six steps, each with a title, a text and actions', () => {
    expect(GUIDE_STEPS).toHaveLength(6);
    GUIDE_STEPS.forEach((step) => {
      expect(step.title.length).toBeGreaterThan(0);
      expect(step.text.length).toBeGreaterThan(0);
      expect(step.actions.length).toBeGreaterThan(0);
    });
  });

  it('step 1 turns the machine on into RUN', () => {
    const session = runSteps(1);
    expect(session.power).toBe(true);
    expect(session.mode).toBe('run');
    expect(shown(session)).toBe('RUN READY');
  });

  it('step 2 evaluates an expression', () => {
    expect(shown(runSteps(2))).toBe('14');
  });

  it('step 3 defines FACT', () => {
    expect(shown(runSteps(3))).toBe('FACT DEFINED');
  });

  it('step 4 evaluates FACT(5) in RUN', () => {
    expect(shown(runSteps(4))).toBe('120');
  });

  it('step 5 assigns FACT to F1', () => {
    const session = runSteps(5);
    expect(shown(session)).toBe('F1 = FACT');
    expect(session.reserve[0]).toBe('FACT');
  });

  it('step 6 calls FACT by its function key', () => {
    expect(shown(runSteps(6))).toBe('120');
  });
});
