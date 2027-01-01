import { describe, expect, it } from 'vitest';

import { EMPTY_PAPER, appendText } from '../src/plotter';

describe('the plotter paper (SPEC 5.9)', () => {
  it('starts empty', () => {
    expect(EMPTY_PAPER).toEqual([]);
  });

  it('appends printed text as lines, in order', () => {
    const paper = appendText(appendText(EMPTY_PAPER, 'FIRST'), 'SECOND\nTHIRD');
    expect(paper).toEqual(['FIRST', 'SECOND', 'THIRD']);
  });

  it('a trailing newline adds no blank line', () => {
    expect(appendText(EMPTY_PAPER, 'LINE\n')).toEqual(['LINE']);
  });

  it('printing nothing adds nothing', () => {
    expect(appendText(EMPTY_PAPER, '')).toEqual([]);
  });

  it('keeps blank lines inside the printed text', () => {
    expect(appendText(EMPTY_PAPER, 'A\n\nB')).toEqual(['A', '', 'B']);
  });
});
