import { describe, expect, it } from 'vitest';

import { currentPhase, headline, statusLine } from '../src/status';

describe('statusLine', () => {
  it('reports the scaffolding phase honestly', () => {
    expect(statusLine({ kind: 'scaffolding' })).toBe(
      'Scaffolding build. The machine is not implemented yet.',
    );
  });

  it('reports the ready phase', () => {
    expect(statusLine({ kind: 'ready' })).toBe('Ready.');
  });

  it('boots into the scaffolding phase for now', () => {
    expect(currentPhase).toEqual({ kind: 'scaffolding' });
  });

  it('names the device', () => {
    expect(headline).toBe('FLAT FC-1500');
  });
});
