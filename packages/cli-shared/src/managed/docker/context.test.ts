import { afterAll, afterEach, beforeEach, expect, mock, setSystemTime, test } from 'bun:test';

import { restoreEnv } from '@visor/cli-shared/env.fixture';

type Engine = { current?: boolean; proxy?: string; down?: boolean };

const originalEnv = { ...process.env };

let engines: Record<string, Engine> = {};
let asked: string[][] = [];
let unavailable = false;

await mock.module('execa', () => ({
  execa: async (_command: string, args: string[]) => {
    asked.push(args);

    if (unavailable) throw new Error('docker unavailable');

    if (args[0] === 'context') {
      return {
        exitCode: 0,
        stdout: Object.entries(engines)
          .map(([name, { current = false }]) => `${name}\t${current}`)
          .join('\n'),
      };
    }

    const engine = engines[args[1] ?? ''];

    return engine?.down
      ? { exitCode: 1, stdout: 'Cannot connect to the Docker daemon' }
      : { exitCode: 0, stdout: engine?.proxy ? `${engine.proxy}\n` : '' };
  },
}));

const { contextEnv } = await import('./context');

let now = Date.now();

const contextFor = async (docker: Record<string, Engine>) => {
  engines = docker;
  now += 60_000;
  setSystemTime(now);

  return (await contextEnv()).DOCKER_CONTEXT;
};

beforeEach(() => {
  asked = [];
  unavailable = false;
  delete process.env['DOCKER_CONTEXT'];
  delete process.env['DOCKER_HOST'];
});

afterEach(() => restoreEnv(originalEnv));

afterAll(() => setSystemTime());

test("the proxy's own context wins, though another is current and its engine runs", async () => {
  expect(await contextFor({ 'desktop-linux': { current: true }, kiri: { proxy: 'running' } })).toBe(
    'kiri',
  );
});

test('a running proxy wins over a stopped one', async () => {
  expect(
    await contextFor({
      'desktop-linux': { current: true, proxy: 'exited' },
      kiri: { proxy: 'running' },
    }),
  ).toBe('kiri');
});

test('a stopped proxy still says where it belongs, so it starts there', async () => {
  expect(await contextFor({ 'desktop-linux': { current: true }, kiri: { proxy: 'exited' } })).toBe(
    'kiri',
  );
});

test('without a proxy anywhere, the current context while it runs, else one that does', async () => {
  expect(await contextFor({ a: {}, b: { current: true } })).toBe('b');
  expect(await contextFor({ a: {}, b: { current: true, down: true } })).toBe('a');
  expect(await contextFor({ a: { down: true }, b: { current: true, down: true } })).toBeUndefined();
});

test("an engine that doesn't answer can't hold the proxy", async () => {
  expect(
    await contextFor({ kiri: { proxy: 'running', down: true }, desktop: { current: true } }),
  ).toBe('desktop');
});

test('a context or host the environment names, or a lone context, is left to docker', async () => {
  const docker = { a: { current: true }, b: { proxy: 'running' } };

  process.env['DOCKER_CONTEXT'] = 'a';
  expect(await contextFor(docker)).toBeUndefined();
  delete process.env['DOCKER_CONTEXT'];
  process.env['DOCKER_HOST'] = 'unix:///tmp/docker.sock';
  expect(await contextFor(docker)).toBeUndefined();
  expect(asked).toEqual([]);
  delete process.env['DOCKER_HOST'];
  expect(await contextFor({ only: { current: true } })).toBeUndefined();
});

test('a failed lookup is not reused, so the next call retries, and a found one is', async () => {
  engines = { desktop: { current: true }, kiri: { proxy: 'running' } };
  now += 60_000;
  setSystemTime(now);
  unavailable = true;

  expect(await contextEnv()).toEqual({});

  unavailable = false;

  expect(await contextEnv()).toEqual({ DOCKER_CONTEXT: 'kiri' });
  expect(await contextEnv()).toEqual({ DOCKER_CONTEXT: 'kiri' });
  expect(asked.filter(([command]) => command === 'context')).toHaveLength(2);
});
