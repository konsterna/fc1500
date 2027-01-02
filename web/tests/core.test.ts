import { afterEach, describe, expect, it } from 'vitest';

import { loadCheckProgram, loadCore, loadInspect, loadPlotTrace, loadPlotTree } from '../src/core';

afterEach(() => {
  globalThis.fc1500 = undefined;
});

describe('loadCore', () => {
  it('reports the core as not loaded when the bridge is absent', () => {
    const core = loadCore();
    expect(core.evaluate('', '1+2', '1300')).toEqual({ ok: false, text: 'ERROR: CORE NOT LOADED' });
    expect(core.checkDefinition('DEF F(X) = X')).toEqual({
      ok: false,
      text: 'ERROR: CORE NOT LOADED',
    });
    expect(core.checkName('', 'F')).toEqual({ ok: false, text: 'ERROR: CORE NOT LOADED' });
  });

  it('reports a single missing bridge function as not loaded', () => {
    globalThis.fc1500 = { evaluate: () => ({ ok: true, text: '3' }) };
    const core = loadCore();
    expect(core.evaluate('', '1+2', '1300')).toEqual({ ok: true, text: '3' });
    expect(core.checkName('', 'F')).toEqual({ ok: false, text: 'ERROR: CORE NOT LOADED' });
  });

  it('passes well-formed results through, with their arguments', () => {
    globalThis.fc1500 = {
      evaluate: (definitions, expression, budget) => ({
        ok: true,
        text: `${definitions}|${expression}|${budget}`,
      }),
      checkDefinition: (definition) => ({ ok: true, text: definition }),
      checkName: () => ({ ok: false, text: 'ERROR: UNDEFINED NAME X' }),
    };
    const core = loadCore();
    const evaluated = core.evaluate('DEFS', 'EXPR', '1300');
    expect(evaluated.ok).toBe(true);
    const config = evaluated.text.split('|').at(2) ?? '';
    const [budget, readingText] = config.split(' ');
    expect(budget).toBe('1300');
    expect(Number(readingText)).toBeGreaterThanOrEqual(0);
    expect(Number(readingText)).toBeLessThan(86400);
    expect(core.checkDefinition('DEF F(X) = X')).toEqual({ ok: true, text: 'DEF F(X) = X' });
    expect(core.checkName('DEFS', 'X')).toEqual({ ok: false, text: 'ERROR: UNDEFINED NAME X' });
  });

  it('splits the recorded sounds off the display text', () => {
    globalThis.fc1500 = {
      evaluate: () => ({ ok: true, text: 'NIL\nSOUNDS 440:250 880:500' }),
    };
    expect(loadCore().evaluate('', 'BEEP(440, 250)', '1300')).toEqual({ ok: true, text: 'NIL' });
  });

  it('splits the shown picture off the display text, after any sounds', () => {
    globalThis.fc1500 = {
      evaluate: () => ({
        ok: true,
        text: '(0 0 8 0 0 0 0)\nSOUNDS 440:250\nPICTURE 0 0 8 0 0 0 0',
      }),
    };
    expect(loadCore().evaluate('', 'SHOW(DOT(3, 2))', '1300')).toEqual({
      ok: true,
      text: '(0 0 8 0 0 0 0)',
      picture: [0n, 0n, 8n, 0n, 0n, 0n, 0n],
    });
  });

  it('turns malformed results into a core fault line', () => {
    const malformed: readonly unknown[] = [
      null,
      'text',
      42,
      { ok: 'yes', text: '3' },
      { ok: true },
      { text: '3' },
      { ok: true, text: 3 },
    ];
    malformed.forEach((result) => {
      globalThis.fc1500 = { evaluate: () => result };
      expect(loadCore().evaluate('', '1', '1300')).toEqual({ ok: false, text: 'ERROR: CORE FAULT' });
    });
  });
});

describe('loadInspect', () => {
  it('reports the core as not loaded when the bridge is absent', () => {
    expect(loadInspect(() => '1300', () => 0)('DUM\n', '0')).toEqual({ ok: false, text: 'ERROR: CORE NOT LOADED' });
  });

  it('passes the source and step count through, with the budget and clock as one configuration text', () => {
    globalThis.fc1500 = {
      inspect: (source, steps, config) => ({ ok: true, text: `${source}@${steps}@${config}` }),
    };
    expect(loadInspect(() => '5200', () => 45296)('DUM\n', '7')).toEqual({
      ok: true,
      text: 'DUM\n@7@5200 45296',
    });
  });

  it('turns malformed results into a core fault line', () => {
    globalThis.fc1500 = { inspect: () => ({ ok: true, text: 9 }) };
    expect(loadInspect(() => '1300', () => 0)('DUM\n', '0')).toEqual({ ok: false, text: 'ERROR: CORE FAULT' });
  });
});

describe('loadCheckProgram', () => {
  it('reports the core as not loaded when the bridge is absent', () => {
    expect(loadCheckProgram()('DEF F(X) = X')).toEqual({
      ok: false,
      text: 'ERROR: CORE NOT LOADED',
    });
  });

  it('passes a well-formed result through, with its argument', () => {
    globalThis.fc1500 = {
      checkProgram: (source) => ({ ok: true, text: source === '' ? '0' : '1' }),
    };
    const checkProgram = loadCheckProgram();
    expect(checkProgram('')).toEqual({ ok: true, text: '0' });
    expect(checkProgram('DEF F(X) = X')).toEqual({ ok: true, text: '1' });
  });

  it('reports a malformed result as a core fault', () => {
    globalThis.fc1500 = { checkProgram: () => 'TWO' };
    expect(loadCheckProgram()('DEF F(X) = X')).toEqual({ ok: false, text: 'ERROR: CORE FAULT' });
  });
});

describe('the plotter calls (SPEC 5.9)', () => {
  it('reports a missing core', () => {
    globalThis.fc1500 = undefined;
    expect(loadPlotTree()('1 + 2')).toEqual({ ok: false, text: 'ERROR: CORE NOT LOADED' });
    expect(loadPlotTrace(() => '1300')('', '1 + 2')).toEqual({
      ok: false,
      text: 'ERROR: CORE NOT LOADED',
    });
  });

  it('passes the expression to plotTree and the definitions, expression and configuration to plotTrace', () => {
    globalThis.fc1500 = {
      plotTree: (expression) => ({ ok: true, text: `TREE ${expression}` }),
      plotTrace: (definitions, expression, config) => ({
        ok: true,
        text: `${definitions}|${expression}|${config}`,
      }),
    };
    expect(loadPlotTree()('1 + 2')).toEqual({ ok: true, text: 'TREE 1 + 2' });
    const traced = loadPlotTrace(() => '5200')('DEFS', 'FACT(3)');
    expect(traced.ok).toBe(true);
    expect(traced.text.startsWith('DEFS|FACT(3)|5200 ')).toBe(true);
  });
});
