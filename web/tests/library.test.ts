import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { LIBRARY } from '../src/library';
import { attemptLoad } from '../src/programfile';
import { initialSession } from '../src/session';

describe('the program library (SPEC 4.5)', () => {
  it('holds the five sample programs, worked examples first', () => {
    expect(LIBRARY.map((entry) => entry.id)).toEqual([
      'factorial',
      'gcd',
      'fibonacci',
      'loan',
      'average',
    ]);
  });

  it('gives every entry a title, a line about it, and an expression to try', () => {
    LIBRARY.forEach((entry) => {
      expect(entry.title).not.toBe('');
      expect(entry.about).not.toBe('');
      expect(entry.example).not.toBe('');
      expect(entry.result).not.toBe('');
    });
  });

  it('holds the core sample texts themselves, read from the samples directory', () => {
    LIBRARY.forEach((entry) => {
      const onDisk = readFileSync(
        fileURLToPath(new URL(`../../core/samples/${entry.id}.fundamental`, import.meta.url)),
        'utf8',
      );
      expect(entry.source).toBe(onDisk);
    });
  });

  it('loads every entry through the program file load', () => {
    LIBRARY.forEach((entry) => {
      const loaded = attemptLoad(initialSession, entry.source, () => ({ ok: true, text: '1' }));
      expect(loaded.definitions).toBe(entry.source);
      expect(loaded.message).toBe('LOADED 1 DEFINITION');
    });
  });
});
