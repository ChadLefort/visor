import { describe, expect, it } from 'bun:test';

import { splitFailure } from './failure';

describe('splitFailure', () => {
  it("splits the CLI's message, the output's end and the log's path", () => {
    const failure = splitFailure(
      new Error(
        'Container command failed. Check Docker Desktop, images and private package access.\nLast output:\nnpm ERR! 404\nnpm ERR! token=ghp_abcdefghijklmnopqrstuvwxyz0123\nFull output: /repo/.git/worktrees/box/managed-container.log',
      ),
    );

    expect(failure.message).toBe(
      'Container command failed. Check Docker Desktop, images and private package access.',
    );
    expect(failure.tail).toEqual(['npm ERR! 404', 'npm ERR! token=[redacted]']);
    expect(failure.log).toBe('/repo/.git/worktrees/box/managed-container.log');
  });

  it('keeps a refusal with no output whole', () => {
    expect(splitFailure(new Error('This worktree uses container mode.'))).toEqual({
      message: 'This worktree uses container mode.',
      tail: [],
    });
  });
});
