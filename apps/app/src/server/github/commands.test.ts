import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT, withAbortSignal } from '@earendil-works/chord/context';
import { NodeExecutionEnv } from '@earendil-works/pi-durable/env/node';

import { runBounded } from './commands';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

test('a command whose run was already stopped never starts', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'visor-run-bounded-'));
  const controller = new AbortController();
  let ran = false;

  directories.push(cwd);
  controller.abort();

  await expect(
    runBounded(new NodeExecutionEnv({ cwd }), ['/bin/sh', '-c', 'touch started'], {
      cwd,
      context: withAbortSignal(controller.signal, BACKGROUND_CONTEXT),
      run: (env, argv, options, context) => {
        ran = true;

        return env.exec(argv, options, context);
      },
    }),
  ).rejects.toThrow();
  expect(ran).toBe(false);
  expect(await Bun.file(join(cwd, 'started')).exists()).toBe(false);
});
