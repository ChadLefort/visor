import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { watchLocalNetwork } from './local-network';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const ROUTER = '192.168.1.1';

// Bun's fetch reports the system's code on the error it throws.
const failing = (code: string) =>
  Object.assign(new TypeError(`${code}: Was there a typo in the url or port?`), { code });

type Answer = 'refused' | 'refused-port' | 'answers';

/** A watch whose router answers each knock in turn as `answers` says, then as the last one does. */
const watch = async (
  answers: Answer[],
  options: { root?: string; online?: () => boolean } = {},
) => {
  const root = options.root ?? (await mkdtemp(join(tmpdir(), 'visor-local-network-')));
  const asked: string[] = [];
  let restarts = 0;

  if (!options.root) roots.push(root);

  await watchLocalNetwork({
    root,
    gateway: async () => (options.online?.() === false ? undefined : ROUTER),
    fetcher: async (url) => {
      asked.push(url);

      const answer = answers[Math.min(asked.length, answers.length) - 1];

      if (answer === 'answers') return new Response(null, { status: 200 });

      throw failing(answer === 'refused' ? 'EHOSTUNREACH' : 'ECONNREFUSED');
    },
    boot: async () => '1795748334',
    restart: async () => {
      restarts += 1;
    },
    checkMs: 0,
    watchMs: 1000,
  });

  return { root, asked, restarts };
};

test('a router refused twice restarts the backend once a boot', async () => {
  const first = await watch(['refused']);

  expect(first.asked).toEqual([`http://${ROUTER}/`, `http://${ROUTER}/`]);
  expect(first.restarts).toBe(1);

  // Still refused after the restart in the same boot, it leaves the backend running.
  expect((await watch(['refused'], { root: first.root })).restarts).toBe(0);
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
