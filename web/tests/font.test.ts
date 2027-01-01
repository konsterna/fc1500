import { describe, expect, it } from 'vitest';

import { BLOCK_GLYPH, glyphFor, GLYPH_HEIGHT, GLYPH_WIDTH } from '../src/font';

describe('glyph geometry', () => {
  it('is five dots wide and seven tall', () => {
    expect(GLYPH_WIDTH).toBe(5);
    expect(GLYPH_HEIGHT).toBe(7);
  });

  it('gives every character of the displayable set its own glyph', () => {
    Array.from({ length: 64 }, (_, offset) => String.fromCharCode(32 + offset)).forEach(
      (character) => {
        const glyph = glyphFor(character);
        expect(glyph, character).toHaveLength(GLYPH_HEIGHT);
        glyph.forEach((row) => {
          expect(row, character).toHaveLength(GLYPH_WIDTH);
          expect(row, character).toMatch(/^[#.]+$/);
        });
        expect(glyph, character).not.toEqual(BLOCK_GLYPH);
      },
    );
  });
});

describe('glyphFor', () => {
  it('draws A with a closed top, a crossbar and open legs', () => {
    expect(glyphFor('A')).toEqual([
      '.###.',
      '#...#',
      '#...#',
      '#####',
      '#...#',
      '#...#',
      '#...#',
    ]);
  });

  it('canonicalizes lowercase to uppercase, like the language', () => {
    expect(glyphFor('a')).toEqual(glyphFor('A'));
    expect(glyphFor('z')).toEqual(glyphFor('Z'));
  });

  it('keeps 0 and O distinct, as a machine display must', () => {
    expect(glyphFor('0')).not.toEqual(glyphFor('O'));
  });

  it('draws a space as a fully dark glyph', () => {
    expect(glyphFor(' ')).toEqual([
      '.....',
      '.....',
      '.....',
      '.....',
      '.....',
      '.....',
      '.....',
    ]);
  });

  it('renders characters outside the set as a solid block', () => {
    expect(glyphFor('~')).toEqual(BLOCK_GLYPH);
    expect(glyphFor('`')).toEqual(BLOCK_GLYPH);
    expect(BLOCK_GLYPH).toEqual([
      '#####',
      '#####',
      '#####',
      '#####',
      '#####',
      '#####',
      '#####',
    ]);
  });
});
