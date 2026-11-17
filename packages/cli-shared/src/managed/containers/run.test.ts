import { afterEach, beforeEach, expect, it, jest, mock } from 'bun:test';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { advanceTime } from '../../timers.fixture';

await mock.module('execa', () => ({ execa: mock() }));

const { execa } = await import('execa');
const { ContainerFailure, installCredentials, PortConflict, runContainer } = await import('./run');

type ContainerRun = Parameters<typeof installCredentials>[0];

const mockedExeca = execa as unknown as ReturnType<typeof mock>;

const child = (result: Record<string, unknown>) =>
  Object.assign(Promise.resolve(result), {
    stdout: { pipe: mock() },
    stderr: { pipe: mock() },
    kill: mock(),
  });

beforeEach(() => jest.resetAllMocks());

it("keeps a failure's output with its credentials taken out, and names port conflicts", async () => {
  const token = `ghp_${'a1'.repeat(18)}`;
  const registry = 'registry-secret-value';

  mockedExeca.mockReturnValue(
    child({ exitCode: 1, stdout: 'sensitive config', stderr: 'port is already allocated: secret' }),
  );

  const conflict = runContainer('docker', ['fake']);

  await expect(conflict).rejects.toThrow('fixed host port');
  await expect(conflict).rejects.toBeInstanceOf(PortConflict);
  mockedExeca.mockReturnValue(
    child({
      exitCode: 1,
      stdout: `npm error 401 for //npm.pkg.github.com/:_authToken=${registry}`,
      stderr: `fetch failed with ${token}`,
    }),
  );

  const failure = await runContainer('devcontainer', ['fake'], {
    input: `${token}\n//npm.pkg.github.com/:_authToken=${registry}\n`,
  }).catch((error: unknown) => error);

  expect(failure).toBeInstanceOf(ContainerFailure);

  const output = failure instanceof ContainerFailure ? failure.output : '';

  expect(output).toContain('npm error 401');
  expect(output).toContain('fetch failed with [redacted]');
  expect(output).not.toContain(token);
  expect(output).not.toContain(registry);
});

it('pipes stdout and stderr without a TTY and returns command failures unchanged', async () => {
  const processChild = child({ exitCode: 47, stdout: undefined });

  mockedExeca.mockReturnValue(processChild);
  expect(await runContainer('devcontainer', ['exec', 'false'], { stream: true })).toEqual({
    stdout: '',
    exitCode: 47,
  });
  expect(processChild.stdout.pipe).toHaveBeenCalledWith(process.stdout, { end: false });
  expect(processChild.stderr.pipe).toHaveBeenCalledWith(process.stderr, { end: false });
  expect(mockedExeca.mock.calls[0][2]).toMatchObject({
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    buffer: false,
    timeout: undefined,
  });
  expect(mockedExeca.mock.calls[0][0]).toBe('node');
  expect(mockedExeca.mock.calls[0][1][0]).toContain('@devcontainers');
  expect(mockedExeca.mock.calls[0][1].slice(1)).toEqual(['exec', 'false']);
});

it('passes credentials as command input without changing the host environment', async () => {
  const original = process.env.NODE_AUTH_TOKEN;

  mockedExeca.mockReturnValue(child({ exitCode: 0, stdout: '' }));
  await runContainer('devcontainer', ['exec', 'install'], { input: 'secret\n' });
  expect(mockedExeca.mock.calls[0][2]).toMatchObject({ input: 'secret\n', stdin: 'pipe' });
  expect(process.env.NODE_AUTH_TOKEN).toBe(original);
});

it.each(['SIGINT', 'SIGTERM'] as const)(
  'sends %s through stdin and stops heartbeats without killing Docker',
  async (signal) => {
    jest.useFakeTimers();
    let finish!: (result: Record<string, unknown>) => void;

    const stdin = {
      on: mock(),
      write: mock(),
      end: mock(),
      destroy: mock(),
      writableNeedDrain: false,
    };

    const processChild = Object.assign(
      new Promise<Record<string, unknown>>((resolve) => {
        finish = resolve;
      }),
      {
        stdin,
        kill: mock(),
      },
    );

    const listeners = process.listeners(signal);

    mockedExeca.mockReturnValue(processChild);

    try {
      const pending = runContainer('docker', ['exec', 'wrapper'], {
        input: 'secret\n',
        heartbeat: true,
      });

      expect(mockedExeca.mock.calls[0][2]).toMatchObject({ stdin: 'pipe', input: undefined });
      expect(stdin.write).toHaveBeenCalledWith(`${Buffer.from('secret\n').toString('base64')}\n`);
      await advanceTime(1_000);
      expect(stdin.write).toHaveBeenCalledTimes(3);

      const handler = process.listeners(signal).find((listener) => !listeners.includes(listener))!;

      handler(signal);
      handler(signal);
      expect(stdin.end).toHaveBeenCalledTimes(1);
      expect(stdin.end).toHaveBeenCalledWith(`${signal.slice(3)}\n`);
      expect(processChild.kill).not.toHaveBeenCalled();
      await advanceTime(1_000);
      expect(stdin.write).toHaveBeenCalledTimes(3);
      finish({ exitCode: 0, stdout: '' });
      await pending;
      expect(stdin.destroy).toHaveBeenCalledTimes(1);
      expect(process.listeners(signal)).toEqual(listeners);
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  },
);

afterEach(() => jest.useRealTimers());

it('a repository that names no private registry gets no login and never asks gh for a token', async () => {
  const root = await mkdtemp(join(tmpdir(), 'managed-credentials-'));
  const asked: string[] = [];

  const run = (async (command: string) => {
    asked.push(command);

    return { stdout: 'private-test-token', exitCode: 0 };
  }) as unknown as ContainerRun;

  try {
    await mkdir(join(root, 'home'));
    await mkdir(join(root, 'repo'));
    await writeFile(join(root, 'home', '.npmrc'), '//npm.pkg.github.com/:_authToken=home-token\n');

    expect(await installCredentials(run, join(root, 'repo'), join(root, 'home'))).toBe('\n\n');
    expect(asked).toEqual([]);

    // A committed link to the owner's own ~/.npmrc names nothing: only the repository's own file does.
    await symlink(join(root, 'home', '.npmrc'), join(root, 'repo', '.npmrc'));
    expect(await installCredentials(run, join(root, 'repo'), join(root, 'home'))).toBe('\n\n');
    expect(asked).toEqual([]);
    await rm(join(root, 'repo', '.npmrc'));

    // Once its own Yarn config names GitHub Packages, it gets that login and the token.
    await writeFile(
      join(root, 'repo', '.yarnrc.yml'),
      'npmScopes:\n  owner:\n    npmRegistryServer: "https://npm.pkg.github.com"\n',
    );
    expect(await installCredentials(run, join(root, 'repo'), join(root, 'home'))).toBe(
      'private-test-token\n//npm.pkg.github.com/:_authToken=home-token\n',
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
