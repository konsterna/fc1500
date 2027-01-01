import { afterEach, describe, expect, it } from 'vitest';

import { loadCore } from '../src/core';

afterEach(() => {
  globalThis.fc1500 = undefined;
});

describe('loadCore', () => {
  it('reports the core as not loaded when the bridge is absent', () => {
    const core = loadCore();
    expect(core.evaluate('', '1+2')).toEqual({ ok: false, text: 'ERROR: CORE NOT LOADED' });
    expect(core.checkDefinition('DEF F(X) = X')).toEqual({
      ok: false,
      text: 'ERROR: CORE NOT LOADED',
    });
    expect(core.checkName('', 'F')).toEqual({ ok: false, text: 'ERROR: CORE NOT LOADED' });
  });

  it('reports a single missing bridge function as not loaded', () => {
    globalThis.fc1500 = { evaluate: () => ({ ok: true, text: '3' }) };
    const core = loadCore();
    expect(core.evaluate('', '1+2')).toEqual({ ok: true, text: '3' });
    expect(core.checkName('', 'F')).toEqual({ ok: false, text: 'ERROR: CORE NOT LOADED' });
  });

  it('passes well-formed results through, with their arguments', () => {
    globalThis.fc1500 = {
      evaluate: (definitions, expression) => ({
        ok: true,
        text: `${definitions}|${expression}`,
      }),
      checkDefinition: (definition) => ({ ok: true, text: definition }),
      checkName: () => ({ ok: false, text: 'ERROR: UNDEFINED NAME X' }),
    };
    const core = loadCore();
    expect(core.evaluate('DEFS', 'EXPR')).toEqual({ ok: true, text: 'DEFS|EXPR' });
    expect(core.checkDefinition('DEF F(X) = X')).toEqual({ ok: true, text: 'DEF F(X) = X' });
    expect(core.checkName('DEFS', 'X')).toEqual({ ok: false, text: 'ERROR: UNDEFINED NAME X' });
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
      expect(loadCore().evaluate('', '1')).toEqual({ ok: false, text: 'ERROR: CORE FAULT' });
    });
  });
});
