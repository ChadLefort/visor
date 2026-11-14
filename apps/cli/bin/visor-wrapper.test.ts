import { afterEach, describe, expect, it } from 'bun:test';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const wrapper = resolve(import.meta.dirname, 'visor-wrapper.sh');

const roots: string[] = [];

// A fake visor that leaves $NEXT_TARGET in the wrapper's cd file and exits with $EXIT_CODE.
const setup = () => {
  const root = mkdtempSync(join(tmpdir(), 'visor-wrapper-'));
  const temp = join(root, 'tmp');
  const bin = join(root, 'bin');
  const worktree = join(root, 'worktree');

  roots.push(root);
  mkdirSync(temp);
  mkdirSync(bin);
  mkdirSync(worktree);
  writeFileSync(
    join(bin, 'visor'),
    '#!/bin/sh\n[ -n "$NEXT_TARGET" ] && printf %s "$NEXT_TARGET" > "$VISOR_CD_FILE"\nexit "$EXIT_CODE"\n',
  );
  chmodSync(join(bin, 'visor'), 0o755);

  const run = (env: Record<string, string> = {}, shell = 'bash') =>
    spawnSync(
      shell,
      ['-c', `source "${wrapper}"; visor wt create main; code=$?; pwd; exit $code`],
      {
        encoding: 'utf8',
        env: {
          PATH: `${bin}:/usr/bin:/bin`,
          HOME: root,
          TMPDIR: temp,
          EXIT_CODE: '0',
          ...env,
        },
        cwd: root,
      },
    );

  return { root, temp, worktree, run };
};

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('visor shell wrapper', () => {
  it('changes into the worktree visor leaves behind and removes its file', () => {
    const { worktree, run, temp } = setup();
    const result = run({ NEXT_TARGET: worktree });

    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe(worktree);
    expect(readdirSync(temp)).toEqual([]);
  });

  // zsh's $status is read-only, so the wrapper can't use it as a variable name.
  it('changes into the worktree under zsh too', () => {
    const { worktree, run } = setup();
    const result = run({ NEXT_TARGET: worktree }, 'zsh');

    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe(worktree);
  });

  it('keeps the exit code and directory when visor fails', () => {
    const { worktree, run, temp } = setup();
    const result = run({ NEXT_TARGET: worktree, EXIT_CODE: '7' });

    expect(result.status).toBe(7);
    expect(result.stdout.trim()).not.toBe(worktree);
    expect(readdirSync(temp)).toEqual([]);
  });

  it.each(['bash', 'zsh'])(
    'runs visor_prerun with the arguments in this shell under %s',
    (shell) => {
      const { root } = setup();

      const result = spawnSync(
        shell,
        [
          '-c',
          `source "${wrapper}"; visor_prerun() { export PRERUN_ARGS="$*"; }; visor wt create main; printenv PRERUN_ARGS`,
        ],
        {
          encoding: 'utf8',
          env: {
            PATH: `${join(root, 'bin')}:/usr/bin:/bin`,
            HOME: root,
            TMPDIR: join(root, 'tmp'),
            EXIT_CODE: '0',
          },
          cwd: root,
        },
      );

      expect(result.stderr).toBe('');
      expect(result.stdout.trim()).toBe('wt create main');
    },
  );

  it('stays put when visor leaves no worktree', () => {
    const { root, run, temp } = setup();
    const result = run();

    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe(realpathSync(root));
    expect(readdirSync(temp)).toEqual([]);
  });
});
