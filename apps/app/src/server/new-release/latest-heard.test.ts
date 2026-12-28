import { afterEach, expect, setSystemTime, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createLatestHeard } from './latest-heard';

const HOUR_MS = 60 * 60_000;

const folders: string[] = [];

afterEach(async () => {
  setSystemTime();
  await Promise.all(folders.splice(0).map((each) => rm(each, { recursive: true, force: true })));
});

const github = async () => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-latest-'));
  const state = { version: '0.2.0', asked: 0, down: false };

  folders.push(folder);

  const answer = async () => {
    state.asked += 1;

    return state.down
      ? new Response(null, { status: 403 })
      : Response.json({ tag_name: `v${state.version}`, draft: false, prerelease: false });
  };

  const download = Object.assign(answer, { preconnect: fetch.preconnect });

  return { state, start: () => createLatestHeard(join(folder, 'latest.json'), download) };
};

const later = (ms: number) => setSystemTime(Date.now() + ms);

test('GitHub is asked once for what everyone wants to know at the same time', async () => {
  const { state, start } = await github();
  const heard = start();

  expect(heard.recent()).toBeUndefined();
  expect(await Promise.all([heard.ask(), heard.ask()])).toEqual(['0.2.0', '0.2.0']);
  await heard.ask();
  expect(state.asked).toBe(1);

  state.version = '0.3.0';
  later(HOUR_MS);
  expect(heard.recent()).toBe('0.2.0');
  expect(await heard.ask()).toBe('0.3.0');
});

test('a restart knows what was heard before it, until that is old', async () => {
  const { state, start } = await github();

  await start().ask();
  expect(start().recent()).toBe('0.2.0');
  expect(await start().ask()).toBe('0.2.0');
  expect(state.asked).toBe(1);

  later(12 * HOUR_MS);
  expect(start().recent()).toBeUndefined();
});

test('no answer is not remembered', async () => {
  const { state, start } = await github();
  const heard = start();

  state.down = true;
  expect(await heard.ask()).toBeUndefined();

  state.down = false;
  expect(await heard.ask()).toBe('0.2.0');
});
