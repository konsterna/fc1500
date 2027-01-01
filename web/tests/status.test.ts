import { describe, expect, it } from 'vitest';

import { currentPhase, headline, statusLine } from '../src/status';

describe('statusLine', () => {
  it('reports the scaffolding phase honestly', () => {
    expect(statusLine({ kind: 'scaffolding' })).toBe(
      'Scaffolding build. The machine is not implemented yet.',
    );
  });

  it('reports the ready phase', () => {
    expect(statusLine({ kind: 'ready' })).toBe(
      'The machine runs in the browser: DEF defines, RUN evaluates, RESERVE assigns the function keys.',
    );
  });

  it('boots into the ready phase', () => {
    expect(currentPhase).toEqual({ kind: 'ready' });
  });

  it('names the device', () => {
    expect(headline).toBe('FLAT FC-1500');
  });
});
