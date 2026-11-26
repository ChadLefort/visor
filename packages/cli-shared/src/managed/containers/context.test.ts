import { expect, test } from 'bun:test';

import { createContextEnv, findContext } from './context';

type Engine = { current?: boolean; proxy?: string; down?: boolean };

// A docker CLI that knows these contexts, each answering `ps` for the proxy as its engine would.
const docker = (engines: Record<string, Engine>) => {
  const asked: string[][] = [];

  const run = async (args: string[]) => {
    asked.push(args);

    if (args[0] === 'context')
      return {
        exitCode: 0,
        stdout: Object.entries(engines)
          .map(([name, { current = false }]) => `${name}\t${current}`)
          .join('\n'),
      };

    const engine = engines[args[1] ?? ''];

    return engine?.down
      ? { exitCode: 1, stdout: 'Cannot connect to the Docker daemon' }
      : { exitCode: 0, stdout: engine?.proxy ? `${engine.proxy}\n` : '' };
  };

  return { run, asked };
};

test("the proxy's own context wins, though another is current and its engine runs", async () => {
  const { run } = docker({
    'desktop-linux': { current: true },
    kiri: { proxy: 'running' },
  });

  expect(await findContext(run, {})).toBe('kiri');
});

test('a running proxy wins over a stopped one', async () => {
  const { run } = docker({
    'desktop-linux': { current: true, proxy: 'exited' },
    kiri: { proxy: 'running' },
  });

  expect(await findContext(run, {})).toBe('kiri');
});

test('a stopped proxy still says where it belongs, so it starts there', async () => {
  const { run } = docker({ 'desktop-linux': { current: true }, kiri: { proxy: 'exited' } });

  expect(await findContext(run, {})).toBe('kiri');
});

test('without a proxy anywhere, the current context while it runs, else one that does', async () => {
  expect(await findContext(docker({ a: {}, b: { current: true } }).run, {})).toBe('b');
  expect(await findContext(docker({ a: {}, b: { current: true, down: true } }).run, {})).toBe('a');
  expect(
    await findContext(docker({ a: { down: true }, b: { current: true, down: true } }).run, {}),
  ).toBeUndefined();
});

test("an engine that doesn't answer can't hold the proxy", async () => {
  const { run } = docker({ kiri: { proxy: 'running', down: true }, desktop: { current: true } });

  expect(await findContext(run, {})).toBe('desktop');
});

test('a context or host the environment names, or a lone context, is left to docker', async () => {
  const { run, asked } = docker({ a: { current: true }, b: { proxy: 'running' } });

  expect(await findContext(run, { DOCKER_CONTEXT: 'a' })).toBeUndefined();
  expect(await findContext(run, { DOCKER_HOST: 'unix:///tmp/docker.sock' })).toBeUndefined();
  expect(asked).toEqual([]);
  expect(await findContext(docker({ only: { current: true } }).run, {})).toBeUndefined();
});

test('a rejected context lookup is not cached so the next call retries', async () => {
  let calls = 0;

  const read = createContextEnv(async () => {
    calls++;

    if (calls === 1) throw new Error('docker unavailable');

    return 'kiri';
  });

  expect(await read()).toEqual({});
  expect(await read()).toEqual({ DOCKER_CONTEXT: 'kiri' });
  expect(calls).toBe(2);
});
