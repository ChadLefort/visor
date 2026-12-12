import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT, withAbortSignal } from '@earendil-works/chord/context';
import { NodeExecutionEnv } from '@earendil-works/pi-durable/env/node';

import { ghJson, runBounded } from './commands';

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

test('a failed gh read says which command failed and how, never what gh printed', async () => {
  const error = await ghJson(
    new NodeExecutionEnv({ cwd: tmpdir() }),
    ['pr', 'checks', '7', '--repo', 'github.com/example/private'],
    {
      cwd: tmpdir(),
      context: BACKGROUND_CONTEXT,
      run: async (_env, _argv, options, context) => {
        options.onOutput?.('HTTP 401: Bad credentials for example/private', context, {
          stream: 'stderr',
        });

        return { ok: true, value: { exitCode: 4 } };
      },
    },
  ).catch((error: unknown) => error);

  expect(error).toMatchObject({ cause: { message: 'gh pr checks exited 4.' } });
});

test('an empty answer reads as nothing to list only when gh says so', async () => {
  const read = (said: string) =>
    ghJson(new NodeExecutionEnv({ cwd: tmpdir() }), ['pr', 'checks', '7'], {
      cwd: tmpdir(),
      context: BACKGROUND_CONTEXT,
      accepted: [0, 1],
      nothingToList: /^no checks reported/m,
      run: async (_env, _argv, options, context) => {
        options.onOutput?.(said, context, { stream: 'stderr' });

        return { ok: true, value: { exitCode: 1 } };
      },
    });

  expect(await read("no checks reported on the 'feature' branch\n")).toBeUndefined();
  await expect(read('HTTP 502: Bad Gateway')).rejects.toMatchObject({
    cause: { message: 'gh pr checks exited 1.' },
  });
});

test('gh is stopped once it prints more than a metadata read can hold', async () => {
  let stopped: AbortSignal | undefined;

  await expect(
    ghJson(new NodeExecutionEnv({ cwd: tmpdir() }), ['api', 'repos/example/fixture'], {
      cwd: tmpdir(),
      context: BACKGROUND_CONTEXT,
      run: async (_env, _argv, options, context) => {
        stopped = context.abortSignal;
        options.onOutput?.('x'.repeat(512 * 1024), context, { stream: 'stdout' });

        return { ok: true, value: { exitCode: 0 } };
      },
    }),
  ).rejects.toThrow('GitHub observation unavailable');
  expect(stopped?.aborted).toBe(true);
});
