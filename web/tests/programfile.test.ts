import { describe, expect, it } from 'vitest';

import type { CheckProgramFunction } from '../src/core';
import { attemptLoad, savedText } from '../src/programfile';
import { initialSession, type Session } from '../src/session';

const withDefinitions = (definitions: string): Session => ({ ...initialSession, definitions });

describe('savedText (SPEC 4.2)', () => {
  it('saves no definitions as an empty file', () => {
    expect(savedText(initialSession)).toBe('');
  });

  it('saves the definitions in entry order with a newline after the last', () => {
    expect(savedText(withDefinitions('DEF F(X) = X'))).toBe('DEF F(X) = X\n');
    expect(savedText(withDefinitions('DEF F(X) = X\nLET Y = 3'))).toBe('DEF F(X) = X\nLET Y = 3\n');
  });
});

describe('attemptLoad (SPEC 4.3)', () => {
  const accepting =
    (count: string): CheckProgramFunction =>
    () => ({ ok: true, text: count });
  const rejecting: CheckProgramFunction = () => ({ ok: false, text: 'ERROR: BUILT-IN NAME CONS' });

  it('replaces the definitions when the core accepts the file', () => {
    const loaded = attemptLoad(withDefinitions('DEF OLD(X) = X'), 'DEF NEW(X) = X\nLET Y = 3', accepting('2'));
    expect(loaded.definitions).toBe('DEF NEW(X) = X\nLET Y = 3');
    expect(loaded.message).toBe('LOADED 2 DEFINITIONS');
  });

  it('keeps the previous definitions and shows the error when the core rejects the file', () => {
    const shown = attemptLoad(withDefinitions('DEF OLD(X) = X'), 'DEF CONS(A, B) = A', rejecting);
    expect(shown.definitions).toBe('DEF OLD(X) = X');
    expect(shown.message).toBe('ERROR: BUILT-IN NAME CONS');
  });

  it('reports a core fault when the accepted count is not a count', () => {
    const shown = attemptLoad(withDefinitions('DEF OLD(X) = X'), 'DEF NEW(X) = X', accepting('ONE'));
    expect(shown.definitions).toBe('DEF OLD(X) = X');
    expect(shown.message).toBe('ERROR: CORE FAULT');
  });
});
