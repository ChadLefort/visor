import { describe, expect, it } from 'bun:test';

import { parseWorktreeArgs } from '@visor/cli-shared/cli/worktree-args';

describe('parseWorktreeArgs', () => {
  it('reads a ref, a ref and a name, or a scope first', () => {
    expect(parseWorktreeArgs(['PROJ-1'])).toEqual({
      scope: 'local',
      ref: 'PROJ-1',
      name: 'PROJ-1',
    });
    expect(parseWorktreeArgs(['PROJ-1', 'PROJ-1-fix'])).toEqual({
      scope: 'local',
      ref: 'PROJ-1',
      name: 'PROJ-1-fix',
    });
    expect(parseWorktreeArgs(['origin', 'PROJ-1'])).toEqual({
      scope: 'origin',
      ref: 'PROJ-1',
      name: 'PROJ-1',
    });
    expect(parseWorktreeArgs(['origin', 'PROJ-1', 'fix'])).toEqual({
      scope: 'origin',
      ref: 'PROJ-1',
      name: 'fix',
    });
  });

  it('explains what is wrong', () => {
    expect(parseWorktreeArgs(['main', 'PROJ-1', 'fix'])).toMatch(/first must be local or origin/);
    expect(parseWorktreeArgs(['origin'])).toMatch(/Name a ref/);
    expect(parseWorktreeArgs(['a', 'b', 'c', 'd'])).toMatch(/Expected/);
  });
});
