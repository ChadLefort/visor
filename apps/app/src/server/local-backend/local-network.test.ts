import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as timers from 'node:timers/promises';

import * as processes from '~/lib/processes/capture';

import * as lanAddress from '../sharing/lan-address';
import { watchLocalNetworkAfterLogin } from './local-network';
import * as loginAgent from './login-agent';

const roots: string[] = [];
const realFetch = globalThis.fetch;
const platform = Object.getOwnPropertyDescriptor(process, 'platform');

afterEach(async () => {
  mock.restore();

  if (platform) Object.defineProperty(process, 'platform', platform);

  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const ROUTER = '192.168.1.1';

// Bun's fetch reports the system's code on the error it throws.
const failing = (code: string) =>
  Object.assign(new TypeError(`${code}: Was there a typo in the url or port?`), { code });

type Answer = 'refused' | 'eperm' | 'eacces' | 'refused-port' | 'answers';

const ERROR_CODES: Record<Exclude<Answer, 'answers'>, string> = {
  refused: 'EHOSTUNREACH',
  eperm: 'EPERM',
  eacces: 'EACCES',
  'refused-port': 'ECONNREFUSED',
};

const tempRoot = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-local-network-'));

  roots.push(root);

  return root;
};

const startedAtLogin = (root: string, answer: () => Promise<Response>) => {
  Object.defineProperty(process, 'platform', { ...platform, value: 'darwin' });
  spyOn(loginAgent, 'daemonLaunch').mockReturnValue({
    executable: process.execPath,
    daemon: join(root, 'daemon.js'),
    root,
    resources: root,
  });
  spyOn(loginAgent, 'startedByLoginAgent').mockReturnValue(true);

  const asked: string[] = [];

  spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      (input: string | URL | Request) => {
        asked.push(input instanceof Request ? input.url : input.toString());

        return answer();
      },
      { preconnect: realFetch.preconnect },
    ),
  );

  return {
    asked,
    gateway: spyOn(lanAddress, 'macGateway').mockResolvedValue(ROUTER),
    restart: spyOn(loginAgent, 'restartLoginAgent').mockResolvedValue(undefined),
  };
};

const watch = async (
  answers: Answer[],
  options: { root?: string; online?: () => boolean; boot?: string } = {},
) => {
  const root = options.root ?? (await tempRoot());
  let asks = 0;

  const { asked, gateway, restart } = startedAtLogin(root, async () => {
    asks += 1;

    const answer = answers[Math.min(asks, answers.length) - 1] ?? 'answers';

    if (answer === 'answers') return new Response(null, { status: 200 });

    throw failing(ERROR_CODES[answer]);
  });

  gateway.mockImplementation(async () => (options.online?.() === false ? undefined : ROUTER));
  spyOn(processes, 'capture').mockResolvedValue({
    code: 0,
    signal: null,
    overLimit: false,
    ok: true,
    stdout: `{ sec = ${options.boot ?? '1795748334'}, usec = 0 } Sun Nov 29 09:12:14 2026\n`,
    stderr: '',
  });
  spyOn(timers, 'setTimeout').mockResolvedValue(undefined);

  await watchLocalNetworkAfterLogin();

  const restarts = restart.mock.calls.length;

  mock.restore();

  return { root, asked, restarts };
};

test('a router refused twice restarts the backend once a boot, and again after a new boot', async () => {
  const first = await watch(['refused']);

  expect(first.asked).toEqual([`http://${ROUTER}/`, `http://${ROUTER}/`]);
  expect(first.restarts).toBe(1);

  expect((await watch(['refused'], { root: first.root })).restarts).toBe(0);

  expect(
    (await watch(['eperm', 'eacces'], { root: first.root, boot: '1795800000' })).restarts,
  ).toBe(1);
});

test('a router that answers, or refuses only the port, leaves the backend alone', async () => {
  for (const answer of ['answers', 'refused-port'] as const) {
    const { asked, restarts } = await watch([answer]);

    expect(asked).toHaveLength(1);
    expect(restarts).toBe(0);
  }
});

test('one refusal while the network comes up is not taken for macOS refusing it', async () => {
  const { asked, restarts } = await watch(['refused', 'answers']);

  expect(asked).toHaveLength(2);
  expect(restarts).toBe(0);
});

test('it waits for a network before asking the router', async () => {
  let checks = 0;
  const { restarts } = await watch(['refused'], { online: () => ++checks > 3 });

  expect(checks).toBeGreaterThan(3);
  expect(restarts).toBe(1);
});

test('stopping the watch cancels the wait cleanly without restarting', async () => {
  const { restart } = startedAtLogin(await tempRoot(), async () => {
    throw failing('EHOSTUNREACH');
  });

  const controller = new AbortController();
  const running = watchLocalNetworkAfterLogin(controller.signal);

  controller.abort();
  await running;

  expect(restart).not.toHaveBeenCalled();
});
