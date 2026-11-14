import { describe, expect, it } from 'bun:test';

import { getNameInputAction } from '@visor/cli-shared/views/worktrees/name-input-logic';

describe('getNameInputAction', () => {
  it('handles insert-mode navigation and submit keys', () => {
    expect(getNameInputAction('insert', 'escape', '')).toEqual({
      type: 'set-mode',
      mode: 'normal',
    });
    expect(getNameInputAction('insert', 'return', '')).toEqual({ type: 'submit' });
    expect(getNameInputAction('insert', 'x', '')).toEqual({ type: 'none' });
  });

  it('uses dd to clear and resets unrelated key sequences', () => {
    expect(getNameInputAction('normal', 'd', '')).toEqual({ type: 'record-delete' });
    expect(getNameInputAction('normal', 'd', 'd')).toEqual({ type: 'clear' });
    expect(getNameInputAction('normal', 'x', 'd')).toEqual({ type: 'reset-last-key' });
  });
});
